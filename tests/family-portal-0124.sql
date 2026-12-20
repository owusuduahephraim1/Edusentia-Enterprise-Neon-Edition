-- Apply to the disposable family-alerts fixture before its existing scenario.
ALTER TABLE class_timetable_entries ADD COLUMN teacher_id uuid;
CREATE TABLE school_settings(email text,phone text,created_at timestamptz);
INSERT INTO school_settings VALUES ('office@example.invalid',null,now());
-- SCENARIO
 INSERT INTO teachers VALUES (d,'Assigned','Teacher',true,null);
 INSERT INTO subjects VALUES (u,'Music',true,null);
 INSERT INTO subjects VALUES (w,'Private class',true,null);
 UPDATE enrollments SET academic_year_id=l WHERE id=e;
 INSERT INTO academic_years VALUES (l,'2026/2027',null);
 INSERT INTO class_timetable_entries VALUES (1,'09:00','10:00',l,u,c,true,d),(2,'10:00','11:00',l,w,gen_random_uuid(),true,d);
 IF guardian_workspace('workspace','{}')#>>'{children,0,timetable,0,teacher}' IS DISTINCT FROM 'Assigned Teacher'
 OR jsonb_array_length(guardian_workspace('workspace','{}')#>'{children,0,timetable}')<>1
 OR guardian_workspace('workspace','{}')#>>'{contact,email}' IS DISTINCT FROM 'office@example.invalid'
 THEN RAISE EXCEPTION 'FAMILY_CLASS_SCOPE'; END IF;
 UPDATE teachers SET active=false WHERE id=d;
 IF guardian_workspace('workspace','{}')#>>'{children,0,timetable,0,teacher}' IS NOT NULL THEN RAISE EXCEPTION 'INACTIVE_TEACHER'; END IF;
