-- Only a disposable PostgreSQL 17 CI database.
CREATE TABLE public.school_closures(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 term_id uuid NOT NULL REFERENCES public.terms(id),
 start_date date NOT NULL,end_date date NOT NULL,deleted_at timestamptz);
CREATE TABLE public.class_attendance_registers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 term_id uuid NOT NULL REFERENCES public.terms(id),
 class_id uuid NOT NULL REFERENCES public.classes(id),
 attendance_date date NOT NULL);
CREATE TABLE public.student_attendance_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 register_id uuid NOT NULL REFERENCES public.class_attendance_registers(id),
 enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
 attendance_status text NOT NULL);
-- Dynamically bound academic dates keep CI valid in future years.
UPDATE public.terms SET start_date=current_date-interval '14 days',
 end_date=current_date+interval '30 days',is_active=true;
UPDATE public.academic_years SET start_date=current_date-interval '14 days',
 end_date=current_date+interval '30 days',is_active=true;
UPDATE public.classes SET class_teacher_id='00000000-0000-4000-8000-000000000020'
 WHERE id='00000000-0000-4000-8000-000000000050';
INSERT INTO public.sba_entry_settings(tenant_id,enabled,policy_confirmed_by)
VALUES('00000000-0000-4000-8000-000000000010',true,'00000000-0000-4000-8000-000000000030');
INSERT INTO public.sba_entry_scopes(
 tenant_id,term_id,class_id,subject_id,scheme_id,component_signature,approved_by
) VALUES(
 '00000000-0000-4000-8000-000000000010',
 '00000000-0000-4000-8000-000000000080',
 '00000000-0000-4000-8000-000000000050',
 '00000000-0000-4000-8000-000000000060',
 '00000000-0000-4000-8000-000000000110',
 '0123456789abcdef0123456789abcdef',
 '00000000-0000-4000-8000-000000000030'
);

-- A second synthetic tenant shares the same class/subject IDs on purpose.
-- SECURITY DEFINER previews must never read another tenant's assessment scope.
INSERT INTO public.sba_entry_settings(tenant_id,enabled,policy_confirmed_by)
VALUES('00000000-0000-4000-8000-000000000099',true,'00000000-0000-4000-8000-000000000030');
INSERT INTO public.sba_entry_scopes(
 tenant_id,term_id,class_id,subject_id,scheme_id,component_signature,approved_by
) VALUES(
 '00000000-0000-4000-8000-000000000099',
 '00000000-0000-4000-8000-000000000080',
 '00000000-0000-4000-8000-000000000050',
 '00000000-0000-4000-8000-000000000060',
 '00000000-0000-4000-8000-000000000110',
 '0123456789abcdef0123456789abcdef',
 '00000000-0000-4000-8000-000000000030'
);

-- Mirror the public term controls in isolated PG17 only.
CREATE TABLE public.academic_period_controls(
 term_id uuid PRIMARY KEY REFERENCES public.terms(id),
 attendance_deadline timestamptz,score_entry_deadline timestamptz,
 attendance_locked boolean NOT NULL DEFAULT false,scores_locked boolean NOT NULL DEFAULT false);
