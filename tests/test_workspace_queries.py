import json
import sqlite3
import unittest
from contextlib import closing

from backend.records import PARENTS, create_tables, read_entities


class WorkspaceQueries(unittest.TestCase):
    def test_one_read_preserves_order_and_project_boundary(self):
        with closing(sqlite3.connect(":memory:")) as db:
            db.execute("CREATE TABLE lab_workspace (id text PRIMARY KEY)")
            create_tables(db)
            for project, key, position in [("lab", "b", 1), ("other", "c", 0), ("lab", "a", 0)]:
                db.execute("INSERT INTO lab_rec_sessions (project,id,position,body) VALUES (?,?,?,?)",
                           (project, key, position, json.dumps({"id": key, "history": [1]})))
            queries = []
            db.set_trace_callback(queries.append)
            state = read_entities(db, str, "lab", {}, include_history=False)
            self.assertEqual(len(queries), 1)
            self.assertEqual(set(state), set(PARENTS))
            self.assertEqual(state["sessions"], [{"id": "a"}, {"id": "b"}])
            self.assertEqual(state["tests"], [])
            self.assertEqual(read_entities(db, str, "other", {})["sessions"], [{"id": "c", "history": [1]}])
