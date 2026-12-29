-- Restore missing SHS relations from the 2026-09-21 tenant foundation.
-- Existing tables and their policies are never replaced. Access via definer RPCs only.
begin;
set local search_path = pg_catalog, public;
do $foundation$
begin
  if to_regclass('public.academic_faculties') is null then
    CREATE TABLE public.academic_faculties (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      code text NOT NULL,
      name text NOT NULL,
      description text DEFAULT ''::text NOT NULL,
      active boolean DEFAULT true NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    );
    ALTER TABLE ONLY public.academic_faculties ADD CONSTRAINT academic_faculties_code_key UNIQUE (code);
    ALTER TABLE ONLY public.academic_faculties ADD CONSTRAINT academic_faculties_pkey PRIMARY KEY (id);
    revoke all on public.academic_faculties from public, edusentia_worker_runtime;
    alter table public.academic_faculties enable row level security;
    alter table public.academic_faculties force row level security;
    create policy shs_school_leadership on public.academic_faculties to current_user
      using (app.current_tenant_id() is not null and public.current_app_role()::text in ('system_admin','principal'));
  end if;
  if to_regclass('public.academic_departments') is null then
    CREATE TABLE public.academic_departments (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      faculty_id uuid,
      code text NOT NULL,
      name text NOT NULL,
      description text DEFAULT ''::text NOT NULL,
      active boolean DEFAULT true NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    );
    ALTER TABLE ONLY public.academic_departments ADD CONSTRAINT academic_departments_code_key UNIQUE (code);
    ALTER TABLE ONLY public.academic_departments ADD CONSTRAINT academic_departments_pkey PRIMARY KEY (id);
    ALTER TABLE ONLY public.academic_departments ADD CONSTRAINT academic_departments_faculty_id_fkey FOREIGN KEY (faculty_id) REFERENCES academic_faculties(id) ON DELETE SET NULL;
    CREATE INDEX academic_departments_faculty_idx ON public.academic_departments USING btree (faculty_id);
    revoke all on public.academic_departments from public, edusentia_worker_runtime;
    alter table public.academic_departments enable row level security;
    alter table public.academic_departments force row level security;
    create policy shs_school_leadership on public.academic_departments to current_user
      using (app.current_tenant_id() is not null and public.current_app_role()::text in ('system_admin','principal'));
  end if;
  if to_regclass('public.academic_programmes') is null then
    CREATE TABLE public.academic_programmes (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      department_id uuid,
      code text NOT NULL,
      name text NOT NULL,
      institution_scope text NOT NULL,
      award_type text DEFAULT ''::text NOT NULL,
      duration_years numeric(4,1),
      description text DEFAULT ''::text NOT NULL,
      active boolean DEFAULT true NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    );
    ALTER TABLE ONLY public.academic_programmes ADD CONSTRAINT academic_programmes_code_key UNIQUE (code);
    ALTER TABLE ONLY public.academic_programmes ADD CONSTRAINT academic_programmes_pkey PRIMARY KEY (id);
    ALTER TABLE ONLY public.academic_programmes ADD CONSTRAINT academic_programmes_duration_chk CHECK (duration_years IS NULL OR duration_years > 0::numeric AND duration_years <= 12::numeric);
    ALTER TABLE ONLY public.academic_programmes ADD CONSTRAINT academic_programmes_scope_chk CHECK (institution_scope = ANY (ARRAY['senior_high'::text, 'tertiary'::text]));
    ALTER TABLE ONLY public.academic_programmes ADD CONSTRAINT academic_programmes_department_id_fkey FOREIGN KEY (department_id) REFERENCES academic_departments(id) ON DELETE SET NULL;
    CREATE INDEX academic_programmes_department_idx ON public.academic_programmes USING btree (department_id);
    revoke all on public.academic_programmes from public, edusentia_worker_runtime;
    alter table public.academic_programmes enable row level security;
    alter table public.academic_programmes force row level security;
    create policy shs_school_leadership on public.academic_programmes to current_user
      using (app.current_tenant_id() is not null and public.current_app_role()::text in ('system_admin','principal'));
  end if;
  if to_regclass('public.academic_levels') is null then
    CREATE TABLE public.academic_levels (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      programme_id uuid,
      code text NOT NULL,
      name text NOT NULL,
      institution_scope text NOT NULL,
      level_order integer NOT NULL,
      active boolean DEFAULT true NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    );
    ALTER TABLE ONLY public.academic_levels ADD CONSTRAINT academic_levels_pkey PRIMARY KEY (id);
    ALTER TABLE ONLY public.academic_levels ADD CONSTRAINT academic_levels_programme_id_code_key UNIQUE (programme_id, code);
    ALTER TABLE ONLY public.academic_levels ADD CONSTRAINT academic_levels_order_chk CHECK (level_order > 0);
    ALTER TABLE ONLY public.academic_levels ADD CONSTRAINT academic_levels_scope_chk CHECK (institution_scope = ANY (ARRAY['senior_high'::text, 'tertiary'::text]));
    ALTER TABLE ONLY public.academic_levels ADD CONSTRAINT academic_levels_programme_id_fkey FOREIGN KEY (programme_id) REFERENCES academic_programmes(id) ON DELETE CASCADE;
    revoke all on public.academic_levels from public, edusentia_worker_runtime;
    alter table public.academic_levels enable row level security;
    alter table public.academic_levels force row level security;
    create policy shs_school_leadership on public.academic_levels to current_user
      using (app.current_tenant_id() is not null and public.current_app_role()::text in ('system_admin','principal'));
  end if;
  if to_regclass('public.shs_programme_subjects') is null then
    CREATE TABLE public.shs_programme_subjects (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      programme_id uuid NOT NULL,
      level_id uuid,
      subject_id uuid NOT NULL,
      subject_category text DEFAULT 'elective'::text NOT NULL,
      required boolean DEFAULT true NOT NULL,
      display_order integer DEFAULT 0 NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL
    );
    ALTER TABLE ONLY public.shs_programme_subjects ADD CONSTRAINT shs_programme_subjects_pkey PRIMARY KEY (id);
    ALTER TABLE ONLY public.shs_programme_subjects ADD CONSTRAINT shs_programme_subjects_programme_id_level_id_subject_id_key UNIQUE (programme_id, level_id, subject_id);
    ALTER TABLE ONLY public.shs_programme_subjects ADD CONSTRAINT shs_programme_subject_category_chk CHECK (subject_category = ANY (ARRAY['core'::text, 'elective'::text, 'optional'::text]));
    ALTER TABLE ONLY public.shs_programme_subjects ADD CONSTRAINT shs_programme_subjects_level_id_fkey FOREIGN KEY (level_id) REFERENCES academic_levels(id) ON DELETE SET NULL;
    ALTER TABLE ONLY public.shs_programme_subjects ADD CONSTRAINT shs_programme_subjects_programme_id_fkey FOREIGN KEY (programme_id) REFERENCES academic_programmes(id) ON DELETE CASCADE;
    ALTER TABLE ONLY public.shs_programme_subjects ADD CONSTRAINT shs_programme_subjects_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
    revoke all on public.shs_programme_subjects from public, edusentia_worker_runtime;
    alter table public.shs_programme_subjects enable row level security;
    alter table public.shs_programme_subjects force row level security;
    create policy shs_school_leadership on public.shs_programme_subjects to current_user
      using (app.current_tenant_id() is not null and public.current_app_role()::text in ('system_admin','principal'));
  end if;
  if to_regclass('public.student_programme_enrollments') is null then
    CREATE TABLE public.student_programme_enrollments (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      student_id uuid NOT NULL,
      programme_id uuid NOT NULL,
      academic_year_id uuid NOT NULL,
      level_id uuid,
      status text DEFAULT 'active'::text NOT NULL,
      started_on date,
      completed_on date,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    );
    ALTER TABLE ONLY public.student_programme_enrollments ADD CONSTRAINT student_programme_enrollments_pkey PRIMARY KEY (id);
    ALTER TABLE ONLY public.student_programme_enrollments ADD CONSTRAINT student_programme_enrollments_student_id_academic_year_id_key UNIQUE (student_id, academic_year_id);
    ALTER TABLE ONLY public.student_programme_enrollments ADD CONSTRAINT student_programme_enrollments_status_chk CHECK (status = ANY (ARRAY['active'::text, 'completed'::text, 'withdrawn'::text, 'deferred'::text, 'suspended'::text]));
    ALTER TABLE ONLY public.student_programme_enrollments ADD CONSTRAINT student_programme_enrollments_academic_year_id_fkey FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON DELETE RESTRICT;
    ALTER TABLE ONLY public.student_programme_enrollments ADD CONSTRAINT student_programme_enrollments_level_id_fkey FOREIGN KEY (level_id) REFERENCES academic_levels(id) ON DELETE SET NULL;
    ALTER TABLE ONLY public.student_programme_enrollments ADD CONSTRAINT student_programme_enrollments_programme_id_fkey FOREIGN KEY (programme_id) REFERENCES academic_programmes(id) ON DELETE RESTRICT;
    ALTER TABLE ONLY public.student_programme_enrollments ADD CONSTRAINT student_programme_enrollments_student_id_fkey FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
    CREATE INDEX student_programme_enrollments_programme_idx ON public.student_programme_enrollments USING btree (programme_id, academic_year_id);
    revoke all on public.student_programme_enrollments from public, edusentia_worker_runtime;
    alter table public.student_programme_enrollments enable row level security;
    alter table public.student_programme_enrollments force row level security;
    create policy shs_school_leadership on public.student_programme_enrollments to current_user
      using (app.current_tenant_id() is not null and public.current_app_role()::text in ('system_admin','principal'));
  end if;
end
$foundation$;
commit;
