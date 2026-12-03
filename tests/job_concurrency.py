"""Exercise the real ledger with independent scoped database logins."""

from concurrent.futures import ThreadPoolExecutor
import secrets
import subprocess
import sys
import threading

TENANT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
CONNECTION = "eeeeeeee-1111-4111-8111-eeeeeeeeeeee"
SCOPE = f"'{TENANT}', '{CONNECTION}', 'fixture', 'default'"
CLAIM = f"select job_id, attempt, cursor from marcom_private.claim_sync_job({SCOPE});"
LOGINS = ("marcom_race_a", "marcom_race_b")
PASSWORD = secrets.token_hex(20)


def verify(container):
    def sql(statement, login=None, fails=False):
        env = ["-e", "PGPASSWORD=" + PASSWORD] if login else []
        host = ["-h", "127.0.0.1"] if login else []
        args = ["docker", "exec", "-i", *env, container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                *host, "-U", login or "postgres", "-d", "postgres"]
        result = subprocess.run(args, input=statement, capture_output=True, text=True, timeout=25)
        if fails:
            assert result.returncode != 0, "Unexpectedly accepted worker action"
        elif result.returncode:
            raise RuntimeError(result.stderr.strip())
        return result.stdout.strip()

    sql(f"""
insert into public.organizations(id,name,base_currency) values ('{TENANT}','Worker test','VND');
insert into public.platform_connections(id,tenant_id,provider,status) values ('{CONNECTION}','{TENANT}','csv','active');
create role {LOGINS[0]} login in role marcom_job_worker password '{PASSWORD}';
create role {LOGINS[1]} login in role marcom_job_worker password '{PASSWORD}';
insert into marcom_private.worker_scopes(database_login,tenant_id,connection_id,resource)
 values ('{LOGINS[0]}','{TENANT}','{CONNECTION}','fixture'), ('{LOGINS[1]}','{TENANT}','{CONNECTION}','fixture');
create table marcom_private.fixture_job_output (id uuid primary key);
grant insert, select on marcom_private.fixture_job_output to {LOGINS[0]}, {LOGINS[1]};
""")
    enqueue = f"select marcom_private.enqueue_sync_job({SCOPE}, 'first');"
    first = sql(enqueue, LOGINS[0])
    assert sql(enqueue, LOGINS[1]) == first, "Enqueue replay created a second job"
    barrier = threading.Barrier(2)

    def contender(login):
        barrier.wait(timeout=10)
        output = sql("begin;\n" + CLAIM + "\nselect pg_sleep(1);\ncommit;\n", login)
        return login, output

    with ThreadPoolExecutor(max_workers=2) as pool:
        seen = dict(pool.map(contender, LOGINS))
    winners = [login for login, output in seen.items() if output]
    assert len(winners) == 1 and seen[winners[0]] == f"{first}|1|", seen
    winner = winners[0]
    other = next(login for login in LOGINS if login != winner)
    sql(f"select marcom_private.finish_sync_job('{first}',1,'succeeded');", other, fails=True)

    # Move the persisted clock boundary rather than sleeping through a real lease timeout.
    sql(f"update public.sync_jobs set lease_until=clock_timestamp()-interval '1 second' where id='{first}';")
    sql(f"select marcom_private.finish_sync_job('{first}',1,'succeeded');", winner, fails=True)
    assert not sql(CLAIM, other)
    assert sql(f"select error_category from public.sync_jobs where id='{first}';") == "lease_expired"
    sql(f"select marcom_private.replay_sync_job('{first}');", other)
    assert sql(CLAIM, other) == f"{first}|2|"
    sql(f"select marcom_private.finish_sync_job('{first}',2,'failed','transient','bad');", other, fails=True)
    sql(f"""
begin;
insert into marcom_private.fixture_job_output values ('{first}');
select marcom_private.finish_sync_job('{first}',2,'succeeded',null,'resume-next','2026-12-01T00:00:00Z');
rollback;
""", other)
    assert sql("select count(*) from marcom_private.fixture_job_output;") == "0"
    assert sql(f"select count(*) from public.sync_checkpoints where tenant_id='{TENANT}';") == "0"
    sql(f"""
begin;
insert into marcom_private.fixture_job_output values ('{first}');
select marcom_private.finish_sync_job('{first}',2,'succeeded',null,'resume-next','2026-12-01T00:00:00Z');
commit;
""", other)
    assert sql("select count(*) from marcom_private.fixture_job_output;") == "1"
    second = sql(f"select marcom_private.enqueue_sync_job({SCOPE}, 'second');", winner)
    assert sql(CLAIM, winner) == f"{second}|1|resume-next"
    sql(f"select marcom_private.finish_sync_job('{second}',1,'failed','permission');", winner)
    sql(f"select marcom_private.replay_sync_job('{second}');", other, fails=True)
    print("PASS: concurrent workers, lease expiry, fenced retry, durable job output, checkpoint recovery and terminal failure")


if __name__ == "__main__":
    verify(sys.argv[1])
