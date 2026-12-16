"""Read-only subscriptions to the lab's casting and testing schedule."""
from datetime import datetime, timedelta, timezone
from collections import defaultdict
import hashlib
import os
import secrets
import time

from fastapi import APIRouter, Depends, Response

from .domain import fail
from .guests import digest
from .store import PROJECT, connect, read, sql

IST=timezone(timedelta(hours=5,minutes=30))

def escape(value):
    return str(value).replace("\\","\\\\").replace("\r","").replace("\n","\\n").replace(",","\\,").replace(";","\\;")

def fold(line):
    part=""
    for ch in line:
        if len((part+ch).encode())>75:
            yield part
            part=" "
        part+=ch
    yield part

def render(state, origin):
    events=[]
    for row in state["sessions"]:
        if row.get("status") in ("Cancelled","Complete"):
            continue
        events.append((row["id"],row["date"],row.get("time"),"Casting · "+row["name"],"casting/"+row["id"]))
    tests=defaultdict(list)
    for row in state["tests"]:
        if row.get("status")=="Planned" and row.get("plannedDate"):
            tests[row["plannedDate"]].append(row)
    for day,rows in tests.items():
        events.append(("tests-"+day,day,None,f"Testing · {len(rows)} scheduled test"+("s" if len(rows)!=1 else ""),"strength"))
    lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//CastLab//Lab schedule//EN","CALSCALE:GREGORIAN","X-WR-CALNAME:CastLab"]
    def utc(dt):
        return dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    stamp=utc(datetime.now(IST))
    for key,day,clock,title,page in sorted(events,key=lambda e:e[1]):
        try:
            start=datetime.fromisoformat(day+"T"+(clock or "09:00")).replace(tzinfo=IST)
        except ValueError:
            start=datetime.fromisoformat(day).replace(hour=9,tzinfo=IST)
        uid=hashlib.sha256((PROJECT+":"+key).encode()).hexdigest()[:32]
        lines.extend(["BEGIN:VEVENT",f"UID:{uid}@castlab","DTSTAMP:"+stamp,"DTSTART:"+utc(start),
                      "DURATION:PT1H","SUMMARY:"+escape(title),"CLASS:PRIVATE","TRANSP:TRANSPARENT",
                      ])
        if origin:
            lines.append("URL:"+origin.rstrip("/")+"/#"+page)
        for offset in ("-P1D","PT0S"):
            lines.extend(["BEGIN:VALARM","ACTION:DISPLAY","TRIGGER:"+offset,"DESCRIPTION:"+escape(title),"END:VALARM"])
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(chunk for line in lines for chunk in fold(line))+"\r\n"

def router(identity):
    api=APIRouter()

    @api.post("/calendar/subscribe")
    def subscribe(user=Depends(identity)):
        token=secrets.token_urlsafe(32)
        with connect() as conn:
            conn.execute(sql("INSERT INTO lab_calendar_links VALUES (?,?,?)"),(PROJECT,user["email"],digest(token)))
        return {"key":token}

    @api.delete("/calendar/subscribe")
    def revoke(user=Depends(identity)):
        with connect() as conn:
            conn.execute(sql("DELETE FROM lab_calendar_links WHERE project=? AND email=?"),(PROJECT,user["email"]))
        return {"ok":True}

    @api.get("/calendar/{key}.ics")
    def calendar(key:str):
        with connect() as conn:
            row=conn.execute(sql("""SELECT m.email,MAX(g.expires) FROM lab_calendar_links l
                JOIN lab_members m ON m.project=l.project AND m.email=l.email
                LEFT JOIN lab_guests g ON g.project=m.project AND g.email=m.email
                WHERE l.project=? AND l.digest=? GROUP BY m.email"""),(PROJECT,digest(key))).fetchone()
            if not row or (row[0].endswith("@guest.invalid") and (not row[1] or row[1]<=time.time())):
                fail("Calendar subscription is unavailable.",404)
            state=read(conn,include_history=False)
        return Response(render(state,os.getenv("LAB_PUBLIC_URL")),media_type="text/calendar",
                        headers={"Cache-Control":"private, no-store","Content-Disposition":'inline; filename="CastLab.ics"'})
    return api
