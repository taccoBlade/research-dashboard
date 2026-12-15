"""Project-scoped relational storage for the research chain."""

from collections import defaultdict
import json

# Ordered parents before children so migration and updates share the same path.
PARENTS = {
    "files": {},
    "doePlans": {"sourceFile":"files"},
    "runs": {"planId":"doePlans"},
    "designs": {"doePlanId":"doePlans","sourceFile":"files"},
    "sessions": {},
    "lots": {"fileId":"files"},
    "protocols": {"fileId":"files"},
    "instruments": {"fileId":"files"},
    "testTemplates": {"protocolId":"protocols"},
    "batches": {"sessionId":"sessions","designId":"designs","runKey":"runs","sourceFile":"files"},
    "specimens": {"batchId":"batches"},
    "curingEvents": {"specimenId":"specimens","fileId":"files"},
    "tests": {"batchId":"batches","specimenId":"specimens","protocolId":"protocols","instrumentId":"instruments","templateId":"testTemplates"},
    "datasets": {},
    "analyses": {"datasetId":"datasets"},
    "reports": {"datasetId":"datasets"},
    "evidence": {"fileId":"files"},
}
REQUIRED_LINKS = {
    "runs":{"planId"},"batches":{"sessionId","designId"},"specimens":{"batchId"},
    "curingEvents":{"specimenId"},"tests":{"batchId"},"analyses":{"datasetId"},
    "reports":{"datasetId"},
}
UNIQUE_LABELS = {"designs":"code","batches":"label","specimens":"label"}
SUPPORTED_EVIDENCE = {"doePlans","runs","designs","sessions","batches","specimens","tests","analyses","datasets","reports","lots","protocols","curingEvents"}


def table(kind):
    return "lab_rec_"+kind.lower()


def id_column(key):
    return "ref_"+key.lower()


def pack(value):
    return json.dumps(value,ensure_ascii=False,allow_nan=False)


def create_tables(conn):
    for kind,parents in PARENTS.items():
        name=table(kind)
        columns=["project text NOT NULL", "id text NOT NULL", "position integer NOT NULL", "body text NOT NULL"]
        clauses=["PRIMARY KEY(project,id)","FOREIGN KEY(project) REFERENCES lab_workspace(id)"]
        for key,parent in parents.items():
            col=id_column(key)
            required=" NOT NULL" if key in REQUIRED_LINKS.get(kind,()) else ""
            columns.append(f"{col} text{required}")
            clauses.append(f"FOREIGN KEY(project,{col}) REFERENCES {table(parent)}(project,id)")
        if kind in UNIQUE_LABELS:
            columns.append("normalized_label text NOT NULL")
            clauses.append("UNIQUE(project,normalized_label)")
        conn.execute(f"CREATE TABLE IF NOT EXISTS {name} ({', '.join(columns+clauses)})")
        for key in parents:
            col=id_column(key)
            conn.execute(f"CREATE INDEX IF NOT EXISTS {name}_{col} ON {name}(project,{col})")
    conn.execute("CREATE TABLE IF NOT EXISTS lab_relational_version (project text PRIMARY KEY REFERENCES lab_workspace(id))")
    conn.execute(f"""CREATE TABLE IF NOT EXISTS lab_dataset_reading (
        project text NOT NULL, dataset text NOT NULL, test text NOT NULL, revision integer NOT NULL, position integer NOT NULL,
        PRIMARY KEY(project,dataset,test),
        FOREIGN KEY(project,dataset) REFERENCES {table('datasets')}(project,id),
        FOREIGN KEY(project,test) REFERENCES {table('tests')}(project,id))""")
    conn.execute(f"""CREATE TABLE IF NOT EXISTS lab_report_analysis (
        project text NOT NULL, report text NOT NULL, analysis text NOT NULL, revision integer NOT NULL,
        PRIMARY KEY(project,report,analysis),
        FOREIGN KEY(project,report) REFERENCES {table('reports')}(project,id),
        FOREIGN KEY(project,analysis) REFERENCES {table('analyses')}(project,id))""")
    for parent in SUPPORTED_EVIDENCE:
        conn.execute(f"""CREATE TABLE IF NOT EXISTS lab_evidence_{parent.lower()} (
            project text NOT NULL, evidence text NOT NULL, target text NOT NULL,
            PRIMARY KEY(project,evidence,target),
            FOREIGN KEY(project,evidence) REFERENCES {table('evidence')}(project,id),
            FOREIGN KEY(project,target) REFERENCES {table(parent)}(project,id))""")
    return [*(table(kind) for kind in PARENTS),"lab_relational_version","lab_dataset_reading","lab_report_analysis",
            *("lab_evidence_"+kind.lower() for kind in SUPPORTED_EVIDENCE)]


def run_key(plan_id, order):
    return f"{plan_id}:{order}"


def sync_runs(state):
    previous={item["id"]:item for item in state.get("runs",[])}
    state["runs"]=[]
    assigned=defaultdict(list)
    specimens=defaultdict(list)
    readings=defaultdict(list)
    for batch in state.get("batches",[]):
        if batch.get("doePlanId") and batch.get("doeOrder"):
            batch["runKey"]=run_key(batch["doePlanId"],batch["doeOrder"])
            assigned[batch["runKey"]].append(batch)
    for item in state.get("specimens",[]):
        specimens[item["batchId"]].append(item)
    for test in state.get("tests",[]):
        readings[test["batchId"]].append(test)
    for plan in state.get("doePlans",[]):
        for source in plan["result"]["runs"]:
            key=run_key(plan["id"],source["order"])
            item=previous.get(key,{"id":key,"revision":1,"history":[]})
            batches=assigned[key]
            tests=[test for batch in batches for test in readings[batch["id"]]]
            cast=any(batch.get("status")=="Cast" for batch in batches)
            if cast and tests and all(test["status"] in {"Recorded","Missed"} for test in tests):
                status="Completed"
            elif cast and any(test["status"]=="Recorded" for test in tests):
                status="Testing"
            elif cast:
                status="Cast"
            elif any(batch.get("status")=="In preparation" for batch in batches):
                status="In preparation"
            elif batches and all(batch.get("status")=="Cancelled" for batch in batches):
                status="On hold"
            else:
                status="Scheduled" if batches else "Planned"
            state["runs"].append({**item,"planId":plan["id"],"order":source["order"],"standard":source["standard"],
                "block":source["block"],"factorValues":source["factorValues"],"control":source.get("control",False),
                "status":item.get("disposition") or status,
                "batchIds":[batch["id"] for batch in batches],
                "specimenIds":[specimen["id"] for batch in batches for specimen in specimens[batch["id"]]],
                "testIds":[test["id"] for test in tests]})


def project_rows(conn, sql, project):
    # Table names come only from the fixed schema. Keep record order within each kind.
    query=" UNION ALL ".join(
        f"SELECT '{kind}' AS kind,id,position,body FROM {table(kind)} WHERE project=?"
        for kind in PARENTS
    )
    return conn.execute(sql(query+" ORDER BY kind,position"),(project,)*len(PARENTS))


def read_entities(conn, sql, project, state, include_history=True):
    state.update({kind:[] for kind in PARENTS})
    for kind,_,_,body in project_rows(conn,sql,project):
        row=json.loads(body)
        if not include_history:
            row.pop("history",None)
        state[kind].append(row)
    return state


def write_entities(conn, sql, project, state):
    sync_runs(state)
    existing=defaultdict(dict)
    for kind,key,position,body in project_rows(conn,sql,project):
        existing[kind][key]=(position,body)
    for kind,parents in PARENTS.items():
        name=table(kind)
        columns=["project","id","position","body",*(id_column(key) for key in parents)]
        if kind in UNIQUE_LABELS:
            columns.append("normalized_label")
        stored=existing[kind]
        for position,row in enumerate(state.get(kind,[])):
            body=pack(row)
            if stored.get(row["id"])==(position,body):
                continue
            values=[project,row["id"],position,body,*(row.get(key) or None for key in parents)]
            if kind in UNIQUE_LABELS:
                values.append(row[UNIQUE_LABELS[kind]].casefold())
            marks=",".join("?" for _ in columns)
            update=",".join(f"{key}=excluded.{key}" for key in columns[2:])
            conn.execute(sql(f"INSERT INTO {name} ({','.join(columns)}) VALUES ({marks}) ON CONFLICT(project,id) DO UPDATE SET {update}"),values)
    for dataset in state.get("datasets",[]):
        for position,row in enumerate(dataset["rows"]):
            conn.execute(sql("INSERT INTO lab_dataset_reading VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING"),
                         (project,dataset["id"],row.get("testId",row["id"]),row["revision"],position))
    for report in state.get("reports",[]):
        for item in report.get("analysisRefs",[]):
            conn.execute(sql("INSERT INTO lab_report_analysis VALUES (?,?,?,?) ON CONFLICT DO NOTHING"),
                         (project,report["id"],item["id"],item["revision"]))
    linked=defaultdict(set)
    query=" UNION ALL ".join(
        f"SELECT '{parent}',evidence,target FROM lab_evidence_{parent.lower()} WHERE project=?"
        for parent in sorted(SUPPORTED_EVIDENCE)
    )
    for parent,evidence,target in conn.execute(sql(query),(project,)*len(SUPPORTED_EVIDENCE)):
        linked[parent].add((evidence,target))
    for parent in SUPPORTED_EVIDENCE:
        name="lab_evidence_"+parent.lower()
        desired={(row["id"],item["id"]) for row in state.get("evidence",[]) for item in row.get("links",[]) if item["kind"]==parent}
        actual=linked[parent]
        for evidence,target in actual-desired:
            conn.execute(sql(f"DELETE FROM {name} WHERE project=? AND evidence=? AND target=?"),(project,evidence,target))
        for evidence,target in desired-actual:
            conn.execute(sql(f"INSERT INTO {name} VALUES (?,?,?)"),(project,evidence,target))
