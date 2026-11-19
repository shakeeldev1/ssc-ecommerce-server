import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = "http://127.0.0.1:3100/api/v1"
PARTNER = "b0000000-0000-4000-8000-000000000001"
GULBERG = None
DHA = None
CARD_A = "7727010300000999"
CARD_B = "7727010300000998"
PASSWORD = "Test@12345"

results = []


def call(method, path, token=None, body=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = resp.read().decode()
            status = resp.status
    except urllib.error.HTTPError as err:
        payload = err.read().decode()
        status = err.code
    if raw:
        return status, payload
    try:
        parsed = json.loads(payload) if payload else {}
    except json.JSONDecodeError:
        parsed = {"raw": payload}
    return status, parsed


def data_of(resp):
    return resp.get("data", resp) if isinstance(resp, dict) else resp


def check(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (("  -> " + str(detail)) if detail and not ok else ""))


def login(email):
    status, resp = call("POST", "/auth/login", body={"email": email, "password": PASSWORD})
    token = data_of(resp).get("accessToken") if status == 200 else None
    check(f"login {email}", token is not None, (status, resp))
    return token


owner = login("owner@cafe.test")
staff = login("staff@cafe.test")
student = login("student@test.test")
admin = login("admin@ssc.test")

status_b, branches_resp = call("GET", "/partner/branches", owner)
for branch in data_of(branches_resp):
    if branch["name"] == "Gulberg outlet":
        GULBERG = branch["id"]
    if branch["name"] == "DHA outlet":
        DHA = branch["id"]
check("owner can list branches", GULBERG is not None and DHA is not None, branches_resp)

# 1. Quote without a branch is refused when the business has branches.
s, r = call("POST", "/partner/redemptions/quote", owner, {"cardNumber": CARD_A, "billAmount": 1000})
check("owner quote without branch is refused", s == 400, (s, r))

# 2. Quote with the Gulberg branch picks the best offer (Lunch deal 10% beats Standard 5%).
s, r = call("POST", "/partner/redemptions/quote", owner, {"cardNumber": CARD_A, "billAmount": 1000, "branchId": GULBERG})
q = data_of(r)
check("owner quote uses Lunch deal at Gulberg", s in (200, 201) and q.get("offer", {}).get("name") == "Lunch deal", (s, r))
check("quote discount is 100 and customer pays 900", q.get("discountAmount") == 100 and q.get("netAmount") == 900, q)
check("quote says the card can be confirmed", q.get("canConfirm") is True, q)

# 3. Confirm with a key records the sale.
key1 = "key-owner-0001"
s, r = call("POST", "/partner/redemptions/confirm", owner, {"cardNumber": CARD_A, "billAmount": 1000, "branchId": GULBERG, "idempotencyKey": key1})
sale1 = data_of(r)
check("owner confirm records a sale", s in (200, 201) and sale1.get("id"), (s, r))

# 4. Same key again returns the same sale (no duplicate).
s, r = call("POST", "/partner/redemptions/confirm", owner, {"cardNumber": CARD_A, "billAmount": 1000, "branchId": GULBERG, "idempotencyKey": key1})
check("retry with same key returns the same sale", s in (200, 201) and data_of(r).get("id") == sale1.get("id"), (s, r))

# 5. The same card within the cooldown is blocked, both in quote and confirm.
s, r = call("POST", "/partner/redemptions/quote", owner, {"cardNumber": CARD_A, "billAmount": 1000, "branchId": GULBERG})
check("quote shows the cooldown", data_of(r).get("cooldownMinutesLeft", 0) > 0 and data_of(r).get("canConfirm") is False, (s, r))
s, r = call("POST", "/partner/redemptions/confirm", owner, {"cardNumber": CARD_A, "billAmount": 1000, "branchId": GULBERG, "idempotencyKey": "key-owner-0002"})
check("confirm inside the cooldown returns 409", s == 409, (s, r))

# 6. Staff assigned to Gulberg: no branch needed, and another branch is refused.
s, r = call("POST", "/partner/redemptions/quote", staff, {"cardNumber": CARD_B, "billAmount": 500})
check("staff quote uses assigned branch", s in (200, 201) and data_of(r).get("branchId") == GULBERG, (s, r))
s, r = call("POST", "/partner/redemptions/quote", staff, {"cardNumber": CARD_B, "billAmount": 500, "branchId": DHA})
check("staff cannot quote at another branch", s == 403, (s, r))
s, r = call("POST", "/partner/redemptions/confirm", staff, {"cardNumber": CARD_B, "billAmount": 500, "idempotencyKey": "key-staff-0001"})
sale2 = data_of(r)
check("staff confirm records a sale", s in (200, 201) and sale2.get("id"), (s, r))

# 7. Reports: owner sees commission; staff sees the same sales without commission.
s, r = call("GET", "/partner/reports/summary", owner)
summary = data_of(r)
check("owner summary counts both sales", s == 200 and summary["total"]["transactionCount"] == 2, (s, r))
check("owner summary shows commission", summary["total"]["commissionTotal"] > 0, summary)
s, r = call("GET", "/partner/reports/summary", staff)
check("staff summary hides commission", data_of(r)["total"]["commissionTotal"] == 0, r)

s, raw = call("GET", "/partner/reports/transactions.csv", owner, raw=True)
lines = raw.strip().splitlines()
check("CSV export has a header and two rows", s == 200 and lines and lines[0].startswith("Invoice") and len(lines) == 3, (s, raw[:200]))
check("CSV header includes commission for owner", "Commission" in lines[0], lines[0] if lines else raw)

# 8. Owner cancels a sale with a reason; cancelling again is refused; totals drop it.
s, r = call("POST", f"/partner/redemptions/{sale2['id']}/cancel", owner, {"reason": "entered wrong bill"})
check("owner cancels a sale with a reason", s in (200, 201) and data_of(r).get("status") == "cancelled", (s, r))
s, r = call("POST", f"/partner/redemptions/{sale2['id']}/cancel", owner, {"reason": "again"})
check("cancelling twice is refused", s == 409, (s, r))
s, r = call("GET", "/partner/reports/summary", owner)
check("cancelled sale leaves the totals", data_of(r)["total"]["transactionCount"] == 1, r)

# 9. Admin sees offers, pauses the lunch deal, and it stops being offered.
s, r = call("GET", f"/admin/partners/{PARTNER}/offers", admin)
offers = data_of(r)
lunch = next((o for o in offers if o["name"] == "Lunch deal"), None)
check("admin lists the partner's offers", s == 200 and lunch is not None, (s, r))
s, r = call("PATCH", f"/admin/partners/{PARTNER}/offers/{lunch['id']}/status", admin, {"status": "paused"})
check("admin pauses the lunch deal", s == 200 and data_of(r).get("status") == "paused", (s, r))
s, r = call("POST", "/partner/redemptions/quote", owner, {"cardNumber": CARD_B, "billAmount": 1000, "branchId": GULBERG})
check("paused offer is no longer chosen", data_of(r).get("offer", {}).get("name") == "Standard discount", r)

# 10. Public directory shows only current, active offers.
s, r = call("GET", "/partners/directory?limit=5")
items = [i for i in data_of(r)["items"] if i["businessName"] == "Test Cafe"]
names = [o["name"] for o in items[0]["offers"]] if items else None
check("directory shows the active standard offer only", names == ["Standard discount"], (s, r))

# 11. Access control.
s, r = call("POST", "/partner/redemptions/quote", student, {"cardNumber": CARD_A, "billAmount": 100, "branchId": GULBERG})
check("student cannot use partner redemption", s == 403, (s, r))
s, r = call("POST", "/partner/redemptions/quote", None, {"cardNumber": CARD_A, "billAmount": 100, "branchId": GULBERG})
check("anonymous request is refused", s == 401, (s, r))

failed = [name for name, ok in results if not ok]
print()
print(f"{len(results) - len(failed)} passed, {len(failed)} failed")
if failed:
    print("Failed: " + "; ".join(failed))
    sys.exit(1)
