import io
import json
import os
import tempfile
import unittest
from zipfile import ZipFile

from fastapi.testclient import TestClient

temporary = tempfile.TemporaryDirectory()
os.environ["LAB_DEMO"] = "1"
os.environ["LAB_DATA_DIR"] = temporary.name

from backend.main import app
from backend.reproduce import render_observations
from backend.science import analyse


class LaboratoryWorkflow(unittest.TestCase):
    def test_cast_review_freeze_and_reproduce(self):
        with TestClient(app) as client:
            def create(kind, data):
                response=client.post("/records/"+kind,json={"data":data})
                self.assertEqual(response.status_code,200,response.text)
                return response.json()
            reviewer={"X-Demo-User":"reviewer@demo.invalid"}
            design=create("designs",{"name":"Unit test mix","code":"QA-1","source":"Manual"})
            protocol=create("protocols",{"name":"Verified fixture method","verified":True})
            session=create("sessions",{"name":"Fixture casting","date":"2026-11-01","status":"Complete"})
            lot=create("lots",{"name":"Fixture slag","code":"LOT-1"})
            batch=create("batches",{"sessionId":session["id"],"designId":design["id"],"label":"QAB-1","lots":[lot["id"]],
                                    "plannedAmounts":[{"material":"Fixture slag","value":2.5,"unit":"kg","lotId":lot["id"]}],
                                    "targetStrength":30,"targetStrengthAge":7,"targetStrengthBasis":"Fixture target"})
            self.assertEqual(batch["plannedAmounts"][0]["value"],2.5)
            self.assertEqual((batch["targetStrength"],batch["targetStrengthAge"]),(30,7))
            specimen=create("specimens",{"batchId":batch["id"],"label":"QAS-1","geometry":"Cube"})
            revised=client.patch("/records/designs/"+design["id"],json={"data":{"name":"Revised fixture mix"},"expected":1,"reason":"Adjust planned quantities"})
            self.assertEqual(revised.status_code,200,revised.text)
            self.assertEqual(client.patch("/records/designs/"+design["id"],json={"data":{"name":"Stale edit"},"expected":1,"reason":"Test conflict"}).status_code,409)

            test=create("tests",{"name":"Compressive strength","batchId":batch["id"],"specimenId":specimen["id"],"status":"Recorded","testDate":"2026-11-08","plannedAge":7,"protocolId":protocol["id"],"load":324000,"area":10000})
            self.assertEqual(test["value"],32.4)
            self.assertEqual(test["actualAge"],7)
            self.assertEqual(test["unit"],"MPa")
            self.assertEqual(client.post("/review/tests/"+test["id"],json={"data":{"action":"submit"}}).status_code,404)
            exports={fmt:client.get("/exports",params={"format":fmt}) for fmt in ("xlsx","json","docx","tex","ipynb","svg","png","pdf")}
            self.assertTrue(all(response.status_code==200 for response in exports.values()))
            self.assertTrue(exports["xlsx"].content.startswith(b"PK"))
            self.assertTrue(exports["png"].content.startswith(b"\x89PNG"))
            self.assertTrue(exports["pdf"].content.startswith(b"%PDF"))
            self.assertNotIn("role",client.get("/workspace",headers=reviewer).json()["user"])
            dataset=client.post("/datasets",json={"data":{"name":"Reviewed fixture"}}).json()
            row=next(row for row in dataset["rows"] if row["testId"]==test["id"])
            self.assertEqual(row["designRevision"],1)
            self.assertEqual(row["designName"],"Unit test mix")
            self.assertEqual(row["batchRecord"]["lotRevisions"],{lot["id"]:1})
            job=client.post("/analyses",json={"data":{"datasetId":dataset["id"],"response":"Compressive strength","age":7,"unit":"MPa","mode":"summary"}}).json()
            result=client.get("/jobs/"+job["id"]).json()
            self.assertEqual(result["status"],"Complete",result)
            self.assertEqual(result["result"]["summaries"][0]["count"],1)
            package=client.get("/exports",params={"format":"zip","dataset":dataset["id"]})
            with ZipFile(io.BytesIO(package.content)) as bundle:
                manifest=json.loads(bundle.read("manifest.json"))
                self.assertEqual(manifest["rows"][0]["load"],324000)
                self.assertIn("science.py",bundle.namelist())
                self.assertIn("figure-01.png",bundle.namelist())

            rendered=io.BytesIO()
            render_observations([row],"Compressive strength","MPa").save(rendered,format="PNG")
            jpeg_or_png=rendered.getvalue()
            attachment=client.post("/files",data={"purpose":"photo","target":session["id"],"batch":batch["id"],"specimen":specimen["id"],"caption":"Casting evidence","altText":"Fixture image"},files={"file":("fixture.png",jpeg_or_png,"image/png")})
            self.assertEqual(attachment.status_code,200,attachment.text)
            photo=attachment.json()
            description_path="/files/"+photo["id"]+"/description"
            change={"expected":1,"data":{"caption":"Casting evidence","altText":"Updated fixture description"}}
            edited=client.patch(description_path,json=change,headers=reviewer)
            self.assertEqual(edited.status_code,200,edited.text)
            self.assertEqual(edited.json()["actorEmail"],reviewer["X-Demo-User"])
            self.assertEqual(edited.json()["history"][0]["altText"],"Fixture image")
            self.assertEqual(client.patch(description_path,json=change).status_code,409)
            self.assertEqual(client.get("/files/"+photo["id"],headers=reviewer).content,jpeg_or_png)
            crack={"specimenId":specimen["id"],"name":"C1","point":"P1","fileId":photo["id"],"scaleMm":10,"scalePixels":100}
            baseline=create("cracks",{**crack,"date":"2026-11-09","pixels":6})
            followup=create("cracks",{**crack,"date":"2026-11-16","pixels":3,"baselineId":baseline["id"]})
            self.assertEqual(followup["closure"],50)
            measurements=client.get("/exports",params={"format":"healing","session":session["id"]},headers=reviewer)
            self.assertEqual(measurements.status_code,200)
            self.assertIn(followup["id"],measurements.text)
            export=client.get("/exports",params={"format":"photos","session":session["id"]})
            with ZipFile(io.BytesIO(export.content)) as bundle:
                self.assertTrue(any(path.startswith("photos/") for path in bundle.namelist()))
                self.assertIn(b"Updated fixture description",bundle.read("photo-captions.csv"))
                readings=json.loads(bundle.read("crack-observations.json"))
                latest=next(row for row in readings if row["id"]==followup["id"])
                self.assertEqual(latest["healingDays"],7)
                self.assertAlmostEqual(latest["widthReductionMm"],0.3)

    def test_automatic_cube_ages(self):
        from backend.fixtures import initial,TEAM
        from backend.domain import update
        state=initial(False)
        user=TEAM[0]
        day=update(state,"sessions",{"name":"End of year","date":"2026-12-25"},user)
        design=update(state,"designs",{"name":"Trial","code":"T","source":"Manual"},user)
        for count,ages in [(1,[28]),(2,[7,28]),(3,[7,14,28]),(5,[7,7,14,28,28]),(6,[7,7,14,14,28,28])]:
            batch=update(state,"batches",{"sessionId":day["id"],"designId":design["id"],"label":str(count)},user)
            update(state,"batches",{"status":"Cast","actualDate":day["date"],"actual":"50g binder","cubeCount":count},user,batch,1)
            tests=[t for t in state["tests"] if t["batchId"]==batch["id"]]
            self.assertEqual([t["plannedAge"] for t in tests],ages)
            self.assertEqual(len(set(t["specimenId"] for t in tests)),count)
            self.assertEqual(tests[-1]["plannedDate"],"2027-01-22")
        self.assertEqual(len(set(s["label"] for s in state["specimens"])),len(state["specimens"]))

    def test_cube_schedule_strength_and_photos(self):
        from PIL import Image
        with TestClient(app) as client:
            def create(kind, data):
                response=client.post("/records/"+kind,json={"data":data})
                self.assertEqual(response.status_code,200,response.text)
                return response.json()
            day=create("sessions",{"name":"Cube day","date":"2026-01-01"})
            design=create("designs",{"name":"Cube mix","source":"Manual","code":"STR-001"})
            batch=create("batches",{"label":"STR-B1","sessionId":day["id"],"designId":design["id"],
                "actualDate":day["date"],"actual":"100 g binder","status":"Cast"})
            data={"cubeSerial":"STR-C1","name":"Compressive strength","batchId":batch["id"],
                  "unit":"MPa","status":"Planned","plannedDate":"2026-01-08","expectedStrength":"30"}
            test=create("tests",data)
            self.assertEqual(client.post("/records/tests",json={"data":data}).status_code,409)
            reading=dict(status="Recorded",testDate="2026-01-08",pace=2,paceUnit="kN/s",value=32)
            url="/records/tests/"+test["id"]
            self.assertEqual(client.patch(url,json={"data":dict(reading,pace=-1),"expected":1}).status_code,422)
            result=client.patch(url,json={"data":reading,"expected":1}).json()
            self.assertEqual((result["actualAge"],result["pace"],result["expectedStrength"]),(7,2,30))
            image=io.BytesIO()
            Image.new("RGB",(3,3)).save(image,"PNG")
            for group in ["Materials","Cubes","Machine reading","After test"]:
                cast=group in ["Materials","Cubes"]
                r=client.post("/files",data={"purpose":"photo" if cast else "equipment","batch":batch["id"],
                    "target":day["id"] if cast else test["id"],"photoGroup":group},files={"file":("cube.png",image.getvalue())})
                self.assertEqual(r.status_code,200,r.text)
                self.assertEqual(r.json()["photoGroup"],group)
                if not cast:
                    self.assertEqual(r.json()["specimen"],test["specimenId"])

    def test_native_doe_import_preserves_reference_readings_without_creating_tests(self):
        from backend.chitosan_study import pilot_xml
        source=pilot_xml(["0","0.1","0.3","0.5"],2,17)
        source=source.replace(b'<resVal id="1">Missing</resVal>',b'<resVal id="1">92</resVal>',1)
        source=source.replace(b'rowStatus="Normal"',b'rowStatus="Ignored"',1)
        with TestClient(app) as client:
            file=client.post("/files",data={"purpose":"import"},files={"file":("source.dxpx",source,"application/octet-stream")}).json()
            parsed=client.post("/imports/"+file["id"])
            self.assertEqual(parsed.status_code,202,parsed.text)
            job=client.get("/jobs/"+parsed.json()["id"]).json()
            self.assertEqual(job["status"],"Complete",job)
            preview=job["result"]
            self.assertEqual(len(preview["runs"]),8)
            self.assertEqual(preview["runs"][0]["sourceResponses"]["1"],"92")
            self.assertFalse(preview["runs"][0]["eligible"])
            self.assertEqual(preview["runs"][0]["block"],"Casting day 1")
            tests_before=client.get("/workspace").json()["tests"]
            request={"job":parsed.json()["id"],"included":[run["order"] for run in preview["runs"] if run["eligible"]],"controls":[],"specimens":6}
            first=client.post("/imports/"+file["id"]+"/commit",json={"data":request})
            self.assertEqual(first.status_code,200,first.text)
            plan=first.json()
            self.assertEqual(plan["result"]["batchCount"],7)
            self.assertNotIn("review",plan)
            self.assertEqual(client.get("/workspace").json()["tests"],tests_before)
            again=client.post("/imports/"+file["id"]+"/commit",json={"data":request})
            self.assertEqual(again.json()["id"],plan["id"])
            self.assertEqual(client.get("/doe/"+plan["id"]+"/native").content,source)
            run=plan["result"]["runs"][0]
            url="/doe/"+plan["id"]+"/schedule"
            payload={"orders":[run["order"]],"block":run["block"],"cast":{"date":"2026-01-01","actual":""}}
            before=client.get("/workspace").json()
            self.assertEqual(client.post(url,json={"data":payload}).status_code,422)
            self.assertEqual(client.get("/workspace").json()["sessions"],before["sessions"])
            saved_day=client.post("/records/sessions",json={"data":{"date":"2026-01-01","name":"Scheduled day"}}).json()
            payload["cast"].update(actual="Binder 100 g",sessionId=saved_day["id"])
            payload["cast"]["cubeCount"]=2.5
            self.assertEqual(client.post(url,json={"data":payload}).status_code,422)
            payload["cast"]["cubeCount"]=9
            cast=client.post(url,json={"data":payload})
            self.assertEqual(cast.status_code,200,cast.text)
            batch=cast.json()[0]
            self.assertEqual(batch["status"],"Cast")
            self.assertEqual(batch["sessionId"],saved_day["id"])
            self.assertEqual(client.post(url,json={"data":payload}).status_code,409)
            state=client.get("/workspace").json()
            planned=[t for t in state["tests"] if t["batchId"]==batch["id"]]
            self.assertEqual([t["plannedDate"] for t in planned],["2026-01-08"]*3+["2026-01-15"]*3+["2026-01-29"]*3)
            self.assertTrue(all(t["status"]=="Planned" for t in planned))
            self.assertEqual(len(state["tests"]),len(tests_before)+9)
            tests_before=state["tests"]
            design=next(d for d in state["designs"] if d["id"]==batch["designId"])
            self.assertEqual({k:v["value"] for k,v in design["fields"].items()},run["factorValues"])
            invalid=client.post("/files",data={"purpose":"doe-results"},files={"file":("invalid.dpdx",b"Invalid")})
            self.assertEqual(invalid.status_code,422)
            uploaded=client.post("/files",data={"purpose":"doe-results","target":plan["id"]},files={"file":("processed.dpdx",source)})
            self.assertEqual(uploaded.status_code,200,uploaded.text)
            processed=uploaded.json()
            response=client.get("/doe-results/"+processed["id"],headers={"X-Demo-User":"reviewer@demo.invalid"})
            self.assertEqual(response.status_code,200,response.text)
            self.assertEqual(response.json()["runs"][0]["sourceResponses"]["1"],"92")
            self.assertEqual(client.get("/files/"+processed["id"]).content,source)
            self.assertEqual(client.get("/workspace").json()["tests"],tests_before)

    def test_doe_picker_rejects_excel_files(self):
        with TestClient(app) as client:
            file=client.post("/files",data={"purpose":"import"},files={"file":("old.xlsx",b"legacy file","application/octet-stream")}).json()
            result=client.post("/imports/"+file["id"])
            self.assertEqual(result.status_code,422)
            self.assertIn(".dxpx",result.json()["detail"])


    def test_independent_batch_weighting_and_confounding(self):
        def point(design,batch,date,value):
            return {"name":"Strength","actualAge":7,"unit":"MPa","designId":design,"batchId":batch,"castDate":date,"fields":{"dose":{"value":1 if design=="A" else 2,"unit":"%"}},"lots":[],"value":value}
        rows=[point("A","a1","day1",10),point("A","a1","day1",12),point("A","a1","day1",14),point("A","a2","day1",20),point("B","b1","day2",8),point("B","b2","day2",10)]
        options={"mode":"compare","response":"Strength","age":7,"unit":"MPa","a":"A","b":"B"}
        result=analyse(rows,options)
        self.assertEqual(result["summaries"][0]["count"],2)
        self.assertEqual(result["difference"],7)
        self.assertLess(result["interval"][0],7)
        self.assertGreater(result["interval"][1],7)
        with self.assertRaisesRegex(ValueError,"aliased"):
            analyse(rows,{**options,"mode":"model","factors":["dose"]})

    def test_quadratic_fit_and_surface_interpolation(self):
        rows=[]
        for i,(a,b) in enumerate([(-1,-1),(-1,0),(-1,1),(0,-1),(0,0),(0,1),(1,-1),(1,0),(1,1),(0,0)]):
            rows.append({"name":"Strength","actualAge":7,"unit":"MPa","designId":f"d{i}","batchId":f"b{i}","castDate":"same day","fields":{"a":{"value":a,"unit":"%"},"b":{"value":b,"unit":"%"}}, "lots":[],"value":25+2*a-b+3*a*b-4*a*a+b*b})
        settings={"mode":"surface","response":"Strength","age":7,"unit":"MPa","factors":["a","b"]}
        result=analyse(rows,settings)
        self.assertEqual(result["anova"]["modelDf"],5)
        self.assertAlmostEqual(result["anova"]["errorSS"],0.0)
        self.assertEqual(len(result["surface"]["points"]),169)
        centre=result["surface"]["points"][84]
        self.assertAlmostEqual(centre["value"],25.0)

if __name__=="__main__":
    unittest.main()
