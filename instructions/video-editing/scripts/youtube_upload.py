"""Upload + schedule videos on YouTube with the official Data API v3.

  tools/venv/bin/python edit/youtube_upload.py auth                 # one-time sign-in (opens your browser)
  tools/venv/bin/python edit/youtube_upload.py upload <job-id> ...  # upload jobs from edit/youtube_jobs.json
  tools/venv/bin/python edit/youtube_upload.py status <video-id>    # check privacy / schedule of a video
  tools/venv/bin/python edit/youtube_upload.py reschedule <video-id> <UTC time>  # move a private scheduled upload
  tools/venv/bin/python edit/youtube_upload.py delete <video-id>    # remove a private *scheduled* upload (to swap it)

Credentials: edit/youtube_client_secret.json (OAuth "Desktop client 1" in SubleasePro), token saved to
edit/youtube_token.json. Both are private to this Mac (chmod 600) and must never be shared or committed.
"""
import json, os, sys, time
import warnings
warnings.filterwarnings("ignore")
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
SECRET = os.path.join(HERE, "youtube_client_secret.json")
TOKEN = os.path.join(HERE, "youtube_token.json")
JOBS = os.path.join(HERE, "youtube_jobs.json")
SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube"]


def creds():
    c = None
    if os.path.exists(TOKEN):
        c = Credentials.from_authorized_user_file(TOKEN, SCOPES)
    if c and c.valid:
        return c
    if c and c.expired and c.refresh_token:
        c.refresh(Request())
    else:
        flow = InstalledAppFlow.from_client_secrets_file(SECRET, SCOPES)
        c = flow.run_local_server(port=0, open_browser=True, prompt="consent",
                                  authorization_prompt_message="Opening Google sign-in in your browser...")
    with open(TOKEN, "w") as f:
        f.write(c.to_json())
    os.chmod(TOKEN, 0o600)
    return c


def yt():
    return build("youtube", "v3", credentials=creds(), cache_discovery=False)


def channel_info(y):
    r = y.channels().list(part="snippet", mine=True).execute()
    return [(i["id"], i["snippet"]["title"]) for i in r.get("items", [])]


def status(y, vid):
    r = y.videos().list(part="status,snippet,processingDetails", id=vid).execute()
    if not r.get("items"):
        return None
    it = r["items"][0]
    return {"id": vid, "title": it["snippet"]["title"], "privacy": it["status"].get("privacyStatus"),
            "publishAt": it["status"].get("publishAt"), "upload": it["status"].get("uploadStatus"),
            "rejection": it["status"].get("rejectionReason"), "failure": it["status"].get("failureReason")}


def upload(y, job):
    body = {
        "snippet": {"title": job["title"], "description": job["description"], "tags": job.get("tags", []),
                    "categoryId": job.get("categoryId", "23"), "defaultLanguage": "en", "defaultAudioLanguage": "en"},
        "status": {"privacyStatus": "private", "selfDeclaredMadeForKids": False},
    }
    if job.get("publishAt"):
        body["status"]["publishAt"] = job["publishAt"]          # private + publishAt = scheduled
    media = MediaFileUpload(os.path.join(PROJ, job["file"]), chunksize=16 * 1024 * 1024, resumable=True)
    req = y.videos().insert(part="snippet,status", body=body, media_body=media, notifySubscribers=True)
    resp, last = None, -1
    while resp is None:
        st, resp = req.next_chunk()
        if st:
            pct = int(st.progress() * 100)
            if pct // 10 != last:
                last = pct // 10
                print(f"  {job['id']}: {pct}%", flush=True)
    vid = resp["id"]
    print(f"  {job['id']}: uploaded -> https://youtu.be/{vid}", flush=True)
    if job.get("thumbnail"):
        try:
            y.thumbnails().set(videoId=vid, media_body=MediaFileUpload(os.path.join(PROJ, job["thumbnail"]))).execute()
            print(f"  {job['id']}: thumbnail set", flush=True)
        except Exception as e:  # e.g. channel not phone-verified for custom thumbnails
            print(f"  {job['id']}: thumbnail NOT set: {e}", flush=True)
    return vid


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "help"
    if cmd == "auth":
        y = yt()
        print("signed in; channel(s):", channel_info(y))
    elif cmd == "status":
        y = yt()
        for vid in sys.argv[2:]:
            print(json.dumps(status(y, vid)))
    elif cmd == "upload":
        y = yt()
        print("channel:", channel_info(y), flush=True)
        jobs = {j["id"]: j for j in json.load(open(JOBS))["jobs"]}
        done = json.load(open(JOBS)).get("uploaded", {})
        for jid in sys.argv[2:]:
            vid = upload(y, jobs[jid])
            time.sleep(3)
            print(json.dumps(status(y, vid)), flush=True)
            d = json.load(open(JOBS))
            d.setdefault("uploaded", {})[jid] = vid
            json.dump(d, open(JOBS, "w"), indent=1, ensure_ascii=False)
    elif cmd == "reschedule":
        # move a private *scheduled* upload to a new publishAt (UTC, e.g. 2026-12-04T20:00:00Z); refuses public videos
        y = yt()
        vid, when = sys.argv[2], sys.argv[3]
        st = status(y, vid)
        if not st or st["privacy"] != "private" or not st.get("publishAt"):
            print("REFUSED (not a private scheduled video):", json.dumps(st))
        else:
            cur = y.videos().list(part="status", id=vid).execute()["items"][0]["status"]
            body = {"id": vid, "status": {"privacyStatus": "private", "publishAt": when,
                                          "selfDeclaredMadeForKids": cur.get("selfDeclaredMadeForKids", False),
                                          "embeddable": cur.get("embeddable", True),
                                          "license": cur.get("license", "youtube"),
                                          "publicStatsViewable": cur.get("publicStatsViewable", True)}}
            y.videos().update(part="status", body=body).execute()
            print(json.dumps(status(y, vid)))
    elif cmd == "delete":
        # only for swapping a scheduled (never public) upload; refuses anything public or unscheduled
        y = yt()
        for vid in sys.argv[2:]:
            st = status(y, vid)
            if not st or st["privacy"] != "private" or not st.get("publishAt"):
                print("REFUSED (not a private scheduled video):", json.dumps(st))
                continue
            y.videos().delete(id=vid).execute()
            print("deleted scheduled upload", vid, st["title"])
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
