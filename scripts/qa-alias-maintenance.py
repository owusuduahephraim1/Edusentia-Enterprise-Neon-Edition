"""Fixed QA targets only. Hold an owner connection, restoring ACL before DDL."""
import os, sys, re, signal
from pathlib import Path
from urllib.parse import urlsplit, unquote

TEMPLATE = 'edusentia_tenant_template'
CEDAR = 'edusentia_scb_000003'
HOST = 'ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech'
OWNER = 'edusentia_owner'
TARGETS = {TEMPLATE:'edusentia_provisioner', CEDAR:'edusentia_provisioner_login'}
FILES = ['0102_permanent_student_public_aliases','0103_student_public_alias_backup_restore','0104_student_public_alias_release_integrity']
phase = 'scope'

def require(ok):
    if not ok:
        raise RuntimeError('refused')

def payload():
    parts = []
    for name in FILES:
        sql = Path('database/reference-compat/'+name+'.sql').read_text()
        body = re.split(r'(?im)^(?:begin|commit);\s*$',sql)
        require(len(body)==3 and not body[2].strip() and name in body[1])
        parts.append(body[1])
    return '\n'.join(parts)

def target_check(db, owner, allowed, connected):
    require(TARGETS.get(db)==owner and db in TARGETS and allowed==(db==CEDAR) and not connected)

def run():
    global phase
    import psycopg2
    env = os.environ
    require(env['GITHUB_REPOSITORY']=='owusuduahephraim1/Edusentia-Enterprise-Neon-Edition'
        and env['GITHUB_ACTOR']=='owusuduahephraim1' and env['GITHUB_REF']=='refs/heads/main'
        and env['GITHUB_EVENT_NAME']=='workflow_dispatch' and env['QA_ACTION']=='REPAIR_QA_ALIAS_SCHEMA')
    url=urlsplit(env['BOOTSTRAP_DATABASE_URL'])
    require(url.hostname==HOST and url.username==OWNER and url.path=='/edusentia' and url.password)
    def connect(name):
        require(name in TARGETS or name=='edusentia')
        conn=psycopg2.connect(host=HOST,dbname=name,user=OWNER,password=unquote(url.password),
            connect_timeout=12,sslmode='verify-full',sslrootcert='/etc/ssl/certs/ca-certificates.crt',
            options='-c statement_timeout=30000 -c lock_timeout=5000')
        conn.autocommit=True
        cur=conn.cursor()
        cur.execute("select current_database(),current_user,current_setting('neon.project_id'),current_setting('neon.branch_id')")
        require(cur.fetchone()==(name,OWNER,'damp-bird-25634962','br-cool-sun-be6i7z3v'))
        return conn,cur
    phase='master'
    master,m=connect('edusentia')
    m.execute("""select count(*)=1 from platform.tenant_control where tenant_code='SCB-000003'
      and database_name='edusentia_scb_000003' and school_name='Synthetic Cedar Basic JHS'
      and license_status='pending_activation' and database_state='failed'
      and not exists(select 1 from platform.tenant_control where tenant_code='NIS-000001')""")
    require(m.fetchone()[0])
    sql=payload()
    for db,role in TARGETS.items():
        def verify_acl():
            m.execute("select pg_get_userbyid(datdba),datallowconn,has_database_privilege('edusentia_owner',oid,'CONNECT') from pg_database where datname=%s",(db,))
            target_check(db,*m.fetchone())
        phase=db+'_acl'
        verify_acl()
        m.execute('set role '+role)
        try:
            m.execute('grant connect on database '+db+' to edusentia_owner')
            if db==TEMPLATE:
                m.execute('alter database '+db+' with allow_connections true')
            phase=db+'_open'
            conn,c=connect(db)
        finally:
            if db==TEMPLATE:
                m.execute('alter database '+db+' with allow_connections false')
            m.execute('revoke connect on database '+db+' from edusentia_owner')
            m.execute('reset role')
            verify_acl()
        phase=db+'_baseline'
        try:
            c.execute('begin')
            c.execute("select not exists(select 1 from public.students),exists(select 1 from app.schema_migrations where version='0101_sba_csv_import')")
            require(c.fetchone()==(True,True))
            c.execute("select count(*) from app.schema_migrations where version=any(%s)",(FILES,))
            n=c.fetchone()[0]
            require(n in (0,3))
            if not n:
                phase=db+'_install'
                # public is owned by pg_database_owner. The installer owns
                # the existing tables, but no longer owns the database.
                c.execute("select has_schema_privilege(current_user,'public','CREATE')")
                temporary = not c.fetchone()[0]
                if temporary:
                    c.execute('set local role '+role)
                    c.execute('grant create on schema public to edusentia_owner')
                    c.execute('reset role')
                c.execute(sql)
                if temporary:
                    c.execute('set local role '+role)
                    c.execute('revoke create on schema public from edusentia_owner')
                    c.execute('reset role')
                    c.execute("select has_schema_privilege(current_user,'public','CREATE')")
                    require(not c.fetchone()[0])
            phase=db+'_verify'
            c.execute("""select has_function_privilege('edusentia_worker_runtime','app.configure_student_public_school_code(text,text)','EXECUTE'),
             not has_table_privilege('edusentia_worker_runtime','public.student_public_aliases','SELECT'),
             not has_function_privilege('edusentia_worker_runtime','app.verify_student_public_alias_release_integrity(text,text)','EXECUTE'),
             (select count(*)=3 from app.schema_migrations where version=any(%s))""",(FILES,))
            require(c.fetchone()==(True,True,True,True))
            c.execute('commit')
        finally:
            conn.close()
        verify_acl()
        print(db+' alias migrations and restored connection policy verified')
    master.close()

if __name__=='__main__':
    if sys.argv[1:]==['--test']:
        payload()
        source=Path(__file__).read_text().split("if __name__")[0]
        order=[source.index(x) for x in ["c.execute('begin')","grant create on schema public","c.execute(sql)","revoke create on schema public","require(not c.fetchone()[0])","c.execute('commit')"]]
        require(order==sorted(order))
        for db,role in TARGETS.items():
            target_check(db,role,db==CEDAR,False)
            for bad in [('edusentia',role,True,False),(db,'other',False,False),(db,role,db!=CEDAR,False),(db,role,db==CEDAR,True)]:
                try: target_check(*bad)
                except RuntimeError: continue
                raise RuntimeError('scope guard failed')
        sys.exit(0)
    def stop(*args):
        raise RuntimeError('cancelled')
    signal.signal(signal.SIGTERM,stop)
    try: run()
    except Exception as error:
        sys.exit('QA maintenance refused: '+phase+' '+str(getattr(error,'pgcode',None) or type(error).__name__))
