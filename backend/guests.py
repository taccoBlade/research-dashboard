"""Private group links and browser-bound guest memberships."""
import hashlib
import hmac
from . import files
import secrets
import time
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, Request, Response

from .domain import event, fail
from .store import PROJECT, add_member, connect, read, save, sql

COOKIE="__Host-castlab"
DAY=86400

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def project_key(seed):
    import base64
    key=files.SERVICE
    if not key:
        fail("Private access is not configured.",503)
    value=hmac.digest(key.encode(),f"castlab-project-v1:{PROJECT}:{seed}".encode(),"sha256")
    return base64.urlsafe_b64encode(value).decode().rstrip("=")

def require_account(user):
    if user["email"].endswith("@guest.invalid"):
        fail("Only account holders can manage invitations.",403)

def guest_identity(token):
    with connect() as conn:
        row=conn.execute(sql("""SELECT m.email,m.name FROM lab_guest_tokens t
            JOIN lab_guests g ON g.project=t.project AND g.email=t.email
            JOIN lab_members m ON m.project=g.project AND m.email=g.email
            WHERE t.project=? AND t.digest=? AND t.expires>? AND g.expires>?"""),
            (PROJECT,digest(token),time.time(),time.time())).fetchone()
    if not row:
        fail("Your guest session has ended. Open your private team link again.",401)
    return {"email":row[0],"name":row[1]}

def router(identity,change_model):
    api=APIRouter()
    Change=change_model

    @api.post("/group-link")
    def create_link(replace:bool=False,user=Depends(identity)):
        """Return the same private project address unless explicitly replaced."""
        require_account(user)
        with connect() as conn:
            suffix=" DO UPDATE SET digest=excluded.digest,expires=excluded.expires" if replace else " DO NOTHING"
            conn.execute(sql("INSERT INTO lab_group_links (project,digest,expires) VALUES (?,?,?) ON CONFLICT(project)"+suffix),
                         (PROJECT,secrets.token_urlsafe(32),-1))
            seed,expires=conn.execute(sql("SELECT digest,expires FROM lab_group_links WHERE project=?"),(PROJECT,)).fetchone()
            if expires!=-1:
                seed=secrets.token_urlsafe(32)
                conn.execute(sql("UPDATE lab_group_links SET digest=?,expires=-1 WHERE project=?"),(seed,PROJECT))
        return {"link":project_key(seed)}

    @api.delete("/group-link")
    def close_link(user=Depends(identity)):
        require_account(user)
        with connect() as conn:
            conn.execute(sql("DELETE FROM lab_group_links WHERE project=?"),(PROJECT,))
        return {"ok":True}

    @api.post("/guest/remove")
    def remove(change:Change,user=Depends(identity)):
        require_account(user)
        email=change.data.get("email")
        with connect() as conn:
            state=read(conn,lock=True)
            if not conn.execute(sql("SELECT 1 FROM lab_guests WHERE project=? AND email=?"),(PROJECT,email)).fetchone():
                fail("Guest not found.",404)
            for table in ("lab_calendar_links","lab_guest_tokens","lab_guests","lab_members"):
                conn.execute(sql(f"DELETE FROM {table} WHERE project=? AND email=?"),(PROJECT,email))
            event(state,user,"members",email,"Removed a guest")
            save(conn,state)
        return {"ok":True}

    @api.post("/guest/{action}")
    def session(action:str,change:Change,request:Request,response:Response,x_castlab:str=Header(default="")):
        """Exchange a private project link for a guest session."""
        if x_castlab!="guest" or action not in ("join","resume","logout"):
            fail("Invalid request.",403)
        response.headers["Cache-Control"]="no-store"
        key=digest(request.cookies.get(COOKIE,""))
        now=time.time()
        with connect() as conn:
            if action=="logout":
                conn.execute(sql("DELETE FROM lab_guest_tokens WHERE project=? AND email IN (SELECT email FROM lab_guests WHERE project=? AND digest=?)"),(PROJECT,PROJECT,key))
                conn.execute(sql("UPDATE lab_guests SET expires=0 WHERE project=? AND digest=?"),(PROJECT,key))
                response.delete_cookie(COOKIE,secure=True,httponly=True,samesite="lax")
                return {"ok":True}
            if action=="join":
                token=change.data.get("link")
                name=" ".join(str(change.data.get("name") or "").split())
                if not 1<=len(name)<=80 or not isinstance(token,str):
                    fail("Enter a name up to 80 characters.")
                record=conn.execute(sql("SELECT digest,expires FROM lab_group_links WHERE project=?"),(PROJECT,)).fetchone()
                if not record or not token.isascii() or not (
                    hmac.compare_digest(project_key(record[0]),token) if record[1]==-1 else
                    record[1]>now and hmac.compare_digest(record[0],digest(token))
                ):
                    fail("This project link is no longer active. Ask for the current link.",403)
                state=read(conn,lock=True)
                conn.execute(sql("""DELETE FROM lab_members WHERE project=? AND email IN
                    (SELECT email FROM lab_guests WHERE project=? AND expires<=?)"""),(PROJECT,PROJECT,now))
                conn.execute(sql("DELETE FROM lab_guests WHERE project=? AND expires<=?"),(PROJECT,now))
                names=conn.execute(sql("SELECT name FROM lab_members WHERE project=?"),(PROJECT,))
                taken={existing.casefold() for existing, in names}
                original=name
                index=1
                while name.casefold() in taken:
                    index+=1
                    name=f"{original} ({index})"
                email=uuid4().hex+"@guest.invalid"
                secret=secrets.token_urlsafe(32)
                add_member(conn,email,name)
                conn.execute(sql("INSERT INTO lab_guests VALUES (?,?,?,?)"),(PROJECT,email,digest(secret),now+365*DAY))
                event(state,{"name":name,"email":email},"members",email,"Opened the private project")
                save(conn,state)
                response.set_cookie(COOKIE,secret,max_age=365*DAY,secure=True,httponly=True,samesite="lax")
            else:
                guest=conn.execute(sql("SELECT email FROM lab_guests WHERE project=? AND digest=? AND expires>?"),(PROJECT,key,now)).fetchone()
                if not guest:
                    fail("Your session has ended.",401)
                email=guest[0]
            access="guest_"+secrets.token_urlsafe(32)
            conn.execute(sql("DELETE FROM lab_guest_tokens WHERE project=? AND expires<=?"),(PROJECT,now))
            conn.execute(sql("INSERT INTO lab_guest_tokens VALUES (?,?,?,?)"),(PROJECT,email,digest(access),now+900))
            return {"token":access}
    return api
