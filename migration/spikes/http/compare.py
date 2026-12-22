"""Compare dio.json with a reqwest run. Prints only the differences."""
import json, sys

IGNORE_RESP = {"date", "connection", "keep-alive", "transfer-encoding", "content-length"}
ERR = {"connectionTimeout": "timeout", "receiveTimeout": "timeout", "sendTimeout": "timeout",
       "connectionError": "connection", "badCertificate": "tls", "cancel": "cancel"}


def norm_err(r):
    t = r.get("errorType")
    if t == "unknown":  # Dio wraps SocketException / RedirectException as unknown
        e = (r.get("error") or "").lower()
        if "redirect" in e:
            return "tooManyRedirects"
        return "connection"
    return ERR.get(t, t)


def req_headers(r):
    e = r.get("echo") or {}
    raw = e.get("rawHeaders") or []
    return [(raw[i].lower(), raw[i + 1]) for i in range(0, len(raw), 2)]


def summarize(r):
    if r["kind"] == "error":
        return {"kind": "error", "type": norm_err(r)}
    e = r.get("echo") or {}
    resp = {}
    for k, v in r["headers"]:
        if k.lower() not in IGNORE_RESP:
            resp[k.lower()] = v if isinstance(v, list) else [v]
    return {
        "kind": "response", "status": r["status"], "redirects": r["redirects"],
        "finalPath": r["finalUrl"].split("127.0.0.1:4010")[-1] if "127.0.0.1:4010" in r["finalUrl"] else r["finalUrl"],
        "bodyLength": None if e else r["bodyLength"], "bodyText": r["bodyText"] if not e else None,
        "echoMethod": e.get("method"), "echoBodyLength": e.get("bodyLength"),
        "echoVersion": e.get("httpVersion"), "reqHeaders": sorted(req_headers(r)), "respHeaders": resp,
    }


a = {r["name"]: r for r in json.load(open(sys.argv[1]))}
b = {r["name"]: r for r in json.load(open(sys.argv[2]))}
diffs = 0
for name in a:
    if name not in b:
        continue
    sa, sb = summarize(a[name]), summarize(b[name])
    keys = [k for k in sa if sa[k] != sb.get(k)]
    keys = [k for k in keys if not (k == "reqHeaders" and set(sa[k]) == set(sb[k]) - {("accept", "*/*")})]
    if keys:
        diffs += 1
        print(f"\n== {name}")
        for k in keys:
            if k == "reqHeaders":
                x, y = set(sa[k]), set(sb[k]) - {("accept", "*/*")}  # accepted: reqwest always adds Accept: */*
                if x == y:
                    continue
                print(f"  request headers only in dio: {sorted(x - y)}\n  request headers only in reqwest: {sorted(y - x)}")
            else:
                print(f"  {k}:\n    dio:     {sa[k]}\n    reqwest: {sb.get(k)}")
print(f"\n{diffs} of {len(a)} scenarios differ")
