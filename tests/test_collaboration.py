import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from test_lab import app
from backend import main, store


class ProjectCollaboration(unittest.TestCase):
    def test_schedule_reminders(self):
        from backend.calendar_feed import render
        state={"sessions":[{"id":"s","name":"Mix 1","date":"2027-01-02","time":"15:00"}],
               "tests":[{"status":"Planned","plannedDate":"2027-01-03"} for _ in range(3)]}
        text=render(state,"https://example.test")
        self.assertEqual(text.count("BEGIN:VEVENT"),2)
        self.assertEqual(text.count("TRIGGER:-P1D"),2)
        self.assertEqual(text.count("TRIGGER:PT0S"),2)
        self.assertIn("DTSTART:20270102T093000Z",text)
        self.assertIn("DTSTART:20270103T033000Z",text)
        self.assertIn("3 scheduled tests",text)
        state["sessions"][0]["status"]="Cancelled"
        state["tests"][0].update(status="Recorded")
        state["tests"][1].update(plannedDate="2027-01-04")
        text=render(state,"https://example.test")
        self.assertNotIn("Mix 1",text)
        self.assertIn("DTSTART:20270104T033000Z",text)

    def test_private_group_links(self):
        email="owner@example.test"
        owner={"Authorization":"Bearer account"}
        guest_header={"X-CastLab":"guest"}
        with tempfile.TemporaryDirectory() as directory, patch.object(store,"DATA",Path(directory)), TestClient(app,base_url="https://testserver") as client:
            with store.connect() as conn:
                store.add_member(conn,email,"Lab owner")
            def roster(conn):
                with patch.object(store,"DEMO",False):
                    return store.members(conn)
            with patch.object(main.files,"SERVICE","temporary-test-key"), patch.object(main,"members",roster), patch.object(main,"DEMO",False), patch.dict(os.environ,{"SUPABASE_PUBLISHABLE_KEY":"key"}), patch.object(main.httpx,"get",return_value=httpx.Response(200,json={"email":email})):
                def join(link,name):
                    return client.post("/guest/join",headers=guest_header,json={"data":{"link":link,"name":name}})
                self.assertEqual(client.post("/group-link").status_code,401)
                self.assertEqual(join("wrong","Guest").status_code,403)
                first=client.post("/group-link",headers=owner).json()["link"]
                self.assertEqual(client.post("/group-link",headers=owner).json()["link"],first)
                second=client.post("/group-link?replace=true",headers=owner).json()["link"]
                self.assertEqual(join(first,"New").status_code,403)
                collision={"Authorization":"Bearer "+join(second,"lab owner").json()["token"]}
                self.assertEqual(client.post("/group-link",headers=collision).status_code,403)
                joined=join(second,"Researcher")
                self.assertEqual(joined.status_code,200,joined.text)
                guest={"Authorization":"Bearer "+joined.json()["token"]}
                workspace=client.get("/workspace",headers=guest).json()
                self.assertEqual(workspace["user"]["name"],"Researcher")
                self.assertNotIn(second,str(workspace))
                first_device=client.cookies.get("__Host-castlab")
                client.cookies.clear()
                other={"Authorization":"Bearer "+join(second,"  RESEARCHER ").json()["token"]}
                self.assertEqual(client.get("/workspace",headers=other).json()["user"],workspace["user"])
                self.assertEqual(client.post("/guest/logout",headers=guest_header,json={}).status_code,200)
                self.assertEqual(client.get("/workspace",headers=other).status_code,401)
                self.assertEqual(client.get("/workspace",headers=guest).status_code,200)
                client.cookies.set("__Host-castlab",first_device,domain="testserver.local")
                self.assertEqual(client.post("/guest/resume",headers=guest_header,json={}).status_code,200)
                client.post("/guest/logout",headers=guest_header,json={})
                guest={"Authorization":"Bearer "+join(second,"researcher").json()["token"]}
                self.assertEqual(client.get("/workspace",headers=guest).json()["user"],workspace["user"])
                key=client.post("/calendar/subscribe",headers=guest).json()["key"]
                feed="/calendar/"+key+".ics"
                self.assertEqual(client.get(feed).status_code,200)
                self.assertEqual(client.get("/calendar/invalid.ics").status_code,404)
                self.assertEqual(client.delete("/calendar/subscribe",headers=guest).status_code,200)
                self.assertEqual(client.get(feed).status_code,404)
                feed="/calendar/"+client.post("/calendar/subscribe",headers=guest).json()["key"]+".ics"
                self.assertEqual(client.post("/group-link",headers=guest).status_code,403)
                self.assertEqual(client.post("/members",headers=guest,json={"data":{}}).status_code,403)
                self.assertEqual(client.delete("/group-link",headers=owner).status_code,200)
                self.assertEqual(join(second,"Later").status_code,403)
                self.assertEqual(client.post("/guest/resume",headers=guest_header,json={"data":{}}).status_code,200)
                self.assertEqual(client.post("/guest/remove",headers=owner,json={"data":workspace["user"]}).status_code,200)
                self.assertEqual(client.get("/workspace",headers=guest).status_code,401)
                self.assertEqual(client.get(feed).status_code,404)
                self.assertEqual(client.post("/guest/resume",headers=guest_header,json={"data":{}}).status_code,401)

    def test_invited_members_share_access_and_keep_legacy_record_history(self):
        professor = "professor@example.test"
        assistant = "assistant@example.test"
        new_member = "new-member@example.test"
        outsider = "outsider@example.test"

        def project_members(conn):
            # Exercise production membership lookup against the isolated test database.
            with patch.object(store, "DEMO", False):
                return store.members(conn)

        def signed_in(url, *, headers, **kwargs):
            return httpx.Response(200, json={"email": headers["Authorization"].removeprefix("Bearer ")})

        def as_user(email):
            return {"Authorization": f"Bearer {email}"}

        with tempfile.TemporaryDirectory() as directory, patch.object(store, "DATA", Path(directory)), TestClient(app) as client:
            with store.connect() as conn:
                conn.executemany("INSERT INTO lab_members VALUES (?,?,?,?)", [
                    (store.PROJECT, professor, "reviewer", "Professor"),
                    (store.PROJECT, assistant, "editor", "Lab assistant"),
                ])

            with (
                patch.object(main, "DEMO", False),
                patch.object(main, "members", project_members),
                patch.object(main.httpx, "get", side_effect=signed_in),
                patch.object(main.httpx, "post", return_value=httpx.Response(200)) as mail,
                patch.dict(os.environ, {"SUPABASE_PUBLISHABLE_KEY": "test-key", "LAB_PUBLIC_URL": "https://castlab.example.test"}),
            ):
                self.assertEqual(client.get("/workspace").status_code, 401)
                self.assertEqual(client.get("/workspace", headers=as_user(outsider)).status_code, 403)
                roster = client.get("/workspace", headers=as_user(professor)).json()["team"]
                self.assertCountEqual(roster, [
                    {"email": professor, "name": "Professor"},
                    {"email": assistant, "name": "Lab assistant"},
                ])
                invited = client.post("/members", json={"data":{"email":new_member,"name":"New collaborator"}},
                                      headers=as_user(professor))
                self.assertEqual(invited.status_code, 200, invited.text)
                mail.assert_called_once()

                created = client.post("/records/sessions", json={"data": {"name":"Casting day","date":"2027-01-15"}},
                                      headers=as_user(assistant))
                self.assertEqual(created.status_code, 200, created.text)
                session = created.json()
                with store.connect() as conn:
                    state = store.read(conn, lock=True)
                    legacy = next(row for row in state["sessions"] if row["id"] == session["id"])
                    legacy.update(review="Reviewed", reviewedBy="Former reviewer")
                    store.save(conn, state)
                path = "/records/sessions/"+session["id"]
                change = {"expected": session["revision"], "data":{"name":"Updated casting day"}}
                updated = client.patch(path, json=change, headers=as_user(professor))
                self.assertEqual(updated.status_code, 200, updated.text)
                self.assertEqual(updated.json()["actorEmail"], professor)
                self.assertEqual(updated.json()["history"][0]["name"], "Casting day")
                self.assertEqual(updated.json()["history"][0]["review"], "Reviewed")
                self.assertEqual(client.patch(path, json=change, headers=as_user(assistant)).status_code, 409)

                uploaded = client.post("/files", data={"purpose":"reference"},
                                       files={"file":("batch.txt",b"batch notes")}, headers=as_user(new_member))
                self.assertEqual(uploaded.status_code, 200, uploaded.text)
                file_path = "/files/"+uploaded.json()["id"]
                self.assertEqual(client.get(file_path, headers=as_user(professor)).content, b"batch notes")
                self.assertEqual(client.get(file_path, headers=as_user(outsider)).status_code, 403)
                activity = client.get("/workspace", headers=as_user(new_member)).json()["activity"]
                entry = next(row for row in activity if row["target"] == session["id"] and row.get("revision") == 2)
                self.assertEqual(entry["actorEmail"], professor)
