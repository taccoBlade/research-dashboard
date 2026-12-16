import json
import os
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path

import psycopg

from .records import PARENTS, create_tables, read_entities, write_entities

DATABASE_URL = os.getenv("DATABASE_URL")
DEMO = os.getenv("LAB_DEMO", "0") == "1"
PROJECT = os.getenv("LAB_PROJECT_ID", "chitosan-geopolymer")
DATA = Path(os.getenv("LAB_DATA_DIR", ".lab")).resolve()

@contextmanager
def connect():
    if DATABASE_URL:
        with psycopg.connect(DATABASE_URL) as conn:
            yield conn
    elif DEMO:
        DATA.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(DATA / "journal.sqlite", timeout=20, isolation_level=None)) as conn:
            conn.execute("PRAGMA foreign_keys=ON")
            with conn:
                conn.execute("BEGIN IMMEDIATE")
                yield conn
    else:
        raise RuntimeError("Set DATABASE_URL or start an isolated LAB_DEMO instance.")

def sql(query):
    return query.replace("?", "%s") if DATABASE_URL else query

def initialize():
    if DEMO and DATABASE_URL:
        raise RuntimeError("Demo mode must use isolated local storage.")
    with connect() as conn:
        if DATABASE_URL:
            conn.execute("SELECT pg_advisory_xact_lock(913725)")
        conn.execute("CREATE TABLE IF NOT EXISTS lab_workspace (id text primary key, body text not null)")
        conn.execute("CREATE TABLE IF NOT EXISTS lab_members (project text not null, email text not null, role text not null, name text not null, primary key(project,email))")
        conn.execute("CREATE TABLE IF NOT EXISTS lab_jobs (id text primary key, project text not null, actor text not null, kind text not null, payload text not null, status text not null, result text, attempts integer not null default 0, lease double precision not null default 0)")
        conn.execute("CREATE TABLE IF NOT EXISTS lab_group_links (project text PRIMARY KEY,digest text NOT NULL,expires double precision NOT NULL)")
        for table in ("lab_guests","lab_guest_tokens"):
            conn.execute(f"CREATE TABLE IF NOT EXISTS {table} (project text NOT NULL,email text NOT NULL,digest text NOT NULL,expires double precision NOT NULL,PRIMARY KEY(project,digest))")
        # Bind each short-lived token to the browser session that issued it.
        if DATABASE_URL:
            conn.execute("ALTER TABLE lab_guest_tokens ADD COLUMN IF NOT EXISTS session_digest text")
        elif "session_digest" not in {row[1] for row in conn.execute("PRAGMA table_info(lab_guest_tokens)")}:
            conn.execute("ALTER TABLE lab_guest_tokens ADD COLUMN session_digest text")
        conn.execute("""UPDATE lab_guest_tokens SET session_digest=(
            SELECT digest FROM lab_guests g WHERE g.project=lab_guest_tokens.project
            AND g.email=lab_guest_tokens.email ORDER BY expires DESC LIMIT 1)
            WHERE session_digest IS NULL""")
        conn.execute("CREATE TABLE IF NOT EXISTS lab_calendar_links (project text NOT NULL,email text NOT NULL,digest text NOT NULL,PRIMARY KEY(project,digest))")
        relational_tables=create_tables(conn)
        if DATABASE_URL:
            for table in ("lab_workspace", "lab_members", "lab_jobs","lab_group_links","lab_guests","lab_guest_tokens","lab_calendar_links", *relational_tables):
                conn.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
                conn.execute(f"REVOKE ALL ON {table} FROM anon, authenticated")
        first_member = (os.getenv("LAB_FIRST_MEMBER_EMAIL") or os.getenv("LAB_OWNER_EMAIL", "")).strip().lower()
        if first_member:
            name = os.getenv("LAB_FIRST_MEMBER_NAME") or os.getenv("LAB_OWNER_NAME") or first_member
            add_member(conn, first_member, name, bootstrap=True)
        from .fixtures import initial
        conn.execute(sql("INSERT INTO lab_workspace VALUES (?,?) ON CONFLICT DO NOTHING"), (PROJECT, json.dumps(initial(DEMO), ensure_ascii=False)))
        if not conn.execute(sql("SELECT project FROM lab_relational_version WHERE project=?"),(PROJECT,)).fetchone():
            legacy=json.loads(conn.execute(sql("SELECT body FROM lab_workspace WHERE id=?"),(PROJECT,)).fetchone()[0])
            save(conn,legacy)
            conn.execute(sql("INSERT INTO lab_relational_version VALUES (?)"),(PROJECT,))

def read(conn, lock=False, include_history=True):
    suffix = " FOR UPDATE" if lock and DATABASE_URL else ""
    state=json.loads(conn.execute(sql("SELECT body FROM lab_workspace WHERE id=?" + suffix), (PROJECT,)).fetchone()[0])
    for key in ("calculations","doePlans","evidence","research","acknowledgements","instruments","testTemplates"):
        state.setdefault(key,[])
    return read_entities(conn,sql,PROJECT,state,include_history)

def save(conn, state):
    write_entities(conn,sql,PROJECT,state)
    settings={key:value for key,value in state.items() if key not in PARENTS}
    conn.execute(sql("UPDATE lab_workspace SET body=? WHERE id=?"), (json.dumps(settings, ensure_ascii=False, allow_nan=False), PROJECT))

def members(conn):
    if DEMO:
        from .fixtures import TEAM
        return TEAM
    return [dict(email=email, name=name) for email, name in conn.execute(sql("SELECT email,name FROM lab_members WHERE project=? ORDER BY name,email"), (PROJECT,))]

def add_member(conn, email, name, *, bootstrap=False):
    # The role column remains for compatibility with existing databases.
    conflict = " ON CONFLICT DO NOTHING" if bootstrap else ""
    conn.execute(sql("INSERT INTO lab_members (project,email,role,name) VALUES (?,?,'collaborator',?)"+conflict), (PROJECT,email,name))
