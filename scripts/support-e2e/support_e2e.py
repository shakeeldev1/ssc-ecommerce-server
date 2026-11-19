import json
import sys
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:3100/api/v1"
PASSWORD = "Test@12345"
SUPPORT_AGENT_ID = "e0000000-0000-4000-8000-000000000001"

results = []


def call(method, path, token=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            status, payload = resp.status, resp.read().decode()
    except urllib.error.HTTPError as err:
        status, payload = err.code, err.read().decode()
    try:
        parsed = json.loads(payload) if payload else {}
    except json.JSONDecodeError:
        parsed = {"raw": payload}
    return status, parsed


def data_of(resp):
    return resp.get("data", resp) if isinstance(resp, dict) else resp


def check(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "  -> " + str(detail)[:300]))


def login(email):
    status, resp = call("POST", "/auth/login", body={"email": email, "password": PASSWORD})
    token = data_of(resp).get("accessToken") if status == 200 else None
    check(f"login {email}", token is not None, (status, resp))
    return token


student = login("student@test.test")
other = login("other@test.test")
agent = login("support@ssc.test")
noperm = login("noperm@ssc.test")

# 1. A student opens a ticket; cannot set urgent priority.
s, r = call("POST", "/support/tickets", student, {
    "category": "card_complaint", "subject": "Card not showing in my account",
    "description": "My card 7727010300000999 does not appear on my dashboard since yesterday."})
ticket = data_of(r)
check("student opens a ticket", s in (200, 201) and ticket.get("ticketNumber", "").startswith("SUP-"), (s, r))
ticket_id = ticket.get("id")

s, r = call("POST", "/support/tickets", student, {
    "category": "payment_complaint", "priority": "urgent", "subject": "Urgent payment problem",
    "description": "I was charged twice for the same order and need it fixed today."})
check("student cannot set urgent priority", s == 403, (s, r))

# 2. Visibility: own list, another student cannot open it, anonymous refused.
s, r = call("GET", "/support/tickets/mine", student)
check("student sees their ticket in my list", any(t["id"] == ticket_id for t in data_of(r)), (s, r))
s, r = call("GET", f"/support/tickets/{ticket_id}", other)
check("another student cannot open the ticket", s == 404, (s, r))
s, r = call("GET", f"/support/tickets/{ticket_id}", None)
check("anonymous request is refused", s == 401, (s, r))

# 3. Queue access: staff without the permission are refused; the agent sees the queue.
s, r = call("GET", "/admin/support/tickets", noperm)
check("staff without the support permission cannot see the queue", s == 403, (s, r))
s, r = call("GET", "/admin/support/tickets?status=open", agent)
queue = data_of(r)
found = next((t for t in queue.get("items", []) if t["id"] == ticket_id), None)
check("support agent sees the ticket in the queue with the requester's name",
      s == 200 and found is not None and found.get("requesterName") == "Test Student", (s, r))

s, r = call("GET", "/admin/support/tickets/agents", agent)
names = [a["name"] for a in data_of(r)] if s == 200 else []
check("agents list has the support agent and not the staff member without the permission",
      s == 200 and "Support Agent" in names and "Staff No Perm" not in names, (s, r))

# 4. Internal note: staff only, hidden from the requester.
s, r = call("POST", f"/support/tickets/{ticket_id}/comments", agent,
            {"body": "Checked the card record; the holder link is missing.", "isInternal": True})
check("agent adds an internal note", s in (200, 201), (s, r))
s, r = call("POST", f"/support/tickets/{ticket_id}/comments", student, {"body": "Trying to add a note", "isInternal": True})
check("student cannot add an internal note", s == 403, (s, r))
s, r = call("GET", f"/support/tickets/{ticket_id}", student)
bodies = [c["body"] for c in data_of(r).get("comments", [])]
check("requester does not see the internal note", not any("holder link" in b for b in bodies), bodies)
s, r = call("GET", f"/support/tickets/{ticket_id}", agent)
bodies = [c["body"] for c in data_of(r).get("comments", [])]
check("agent sees the internal note", any("holder link" in b for b in bodies), bodies)

# 5. Assignment: only support staff can be assigned; then the agent takes the ticket and sets urgent.
s, r = call("PATCH", f"/admin/support/tickets/{ticket_id}", agent, {"assignedToUserId": "e0000000-0000-4000-8000-000000000002"})
check("cannot assign to a staff member without the permission", s == 400, (s, r))
s, r = call("PATCH", f"/admin/support/tickets/{ticket_id}", agent, {"assignedToUserId": SUPPORT_AGENT_ID, "status": "in_progress", "priority": "urgent"})
t = data_of(r)
check("agent takes the ticket, sets in progress and urgent",
      s == 200 and t.get("status") == "in_progress" and t.get("priority") == "urgent" and t.get("assignedToName") == "Support Agent", (s, r))

# 6. Resolve, then the requester replies, which reopens the ticket.
s, r = call("PATCH", f"/admin/support/tickets/{ticket_id}", agent, {"status": "resolved"})
check("agent resolves the ticket", s == 200 and data_of(r).get("resolvedAt") is not None, (s, r))
s, r = call("POST", f"/support/tickets/{ticket_id}/comments", student, {"body": "It still does not show, sorry."})
check("requester reply reopens the ticket", s in (200, 201) and data_of(r).get("status") == "open", (s, r))

# 7. Invalid move is refused; closing blocks further replies.
s, r = call("PATCH", f"/admin/support/tickets/{ticket_id}", agent, {"status": "closed"})
check("agent closes the ticket", s == 200 and data_of(r).get("status") == "closed", (s, r))
s, r = call("PATCH", f"/admin/support/tickets/{ticket_id}", agent, {"status": "in_progress"})
check("a closed ticket cannot be reopened by staff", s == 422, (s, r))
s, r = call("POST", f"/support/tickets/{ticket_id}/comments", student, {"body": "One more question"})
check("a closed ticket refuses new replies", s == 409, (s, r))

# 8. Second ticket: resolved cannot jump straight back to in progress.
s, r = call("POST", "/support/tickets", student, {
    "category": "technical_complaint", "subject": "App crashes on checkout",
    "description": "The site shows a blank page when I press place order on my phone."})
second = data_of(r).get("id")
s, r = call("PATCH", f"/admin/support/tickets/{second}", agent, {"status": "resolved"})
s, r = call("PATCH", f"/admin/support/tickets/{second}", agent, {"status": "in_progress"})
check("resolved cannot move straight to in progress", s == 422, (s, r))

# 9. Filters.
s, r = call("GET", "/admin/support/tickets?status=closed", agent)
check("filter by status finds the closed ticket", s == 200 and any(t["id"] == ticket_id for t in data_of(r)["items"]), (s, r))
s, r = call("GET", "/admin/support/tickets?assignee=me", agent)
check("filter by assignee=me finds the assigned ticket", s == 200 and any(t["id"] == ticket_id for t in data_of(r)["items"]), (s, r))

failed = [name for name, ok in results if not ok]
print()
print(f"{len(results) - len(failed)} passed, {len(failed)} failed")
if failed:
    print("Failed: " + "; ".join(failed))
    sys.exit(1)
