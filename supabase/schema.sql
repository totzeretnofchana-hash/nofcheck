-- NofCheck: להריץ פעם אחת ב-Supabase > SQL Editor
create table profiles (id uuid primary key references auth.users on delete cascade, email text, role text not null default 'user' check (role in ('user','admin')));
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,email) values (new.id,new.email); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();
create or replace function is_admin() returns boolean language sql security definer stable set search_path=public as
$$ select exists(select 1 from profiles where id=auth.uid() and role='admin') $$;

create table templates (id uuid primary key default gen_random_uuid(), name text not null, description text, position int default 0, published boolean default true, updated_at timestamptz default now());
create table template_items (id uuid primary key default gen_random_uuid(), template_id uuid not null references templates on delete cascade, parent_id uuid references template_items on delete cascade, title text not null, explanation text, position int default 0);
create table template_versions (id uuid primary key default gen_random_uuid(), template_id uuid not null references templates on delete cascade, version int not null, snapshot jsonb not null, created_at timestamptz default now());

create table projects (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade, name text not null, client text, description text, opened_on date default current_date, notes text, updated_at timestamptz default now());
create table project_plans (id uuid primary key default gen_random_uuid(), project_id uuid not null references projects on delete cascade, user_id uuid not null default auth.uid(), name text not null, template_id uuid references templates on delete set null, created_at timestamptz default now());
create table checklist_items (id uuid primary key default gen_random_uuid(), plan_id uuid not null references project_plans on delete cascade, user_id uuid not null default auth.uid(), parent_id uuid references checklist_items on delete cascade, title text not null, explanation text, done boolean default false, not_relevant boolean default false, note text, position int default 0, updated_at timestamptz default now());
-- הערות אישיות והתקדמות נשמרות בתוך checklist_items (note, done, not_relevant)

alter table profiles enable row level security; alter table templates enable row level security; alter table template_items enable row level security;
alter table template_versions enable row level security; alter table projects enable row level security; alter table project_plans enable row level security; alter table checklist_items enable row level security;

create policy "own profile" on profiles for select using (id=auth.uid() or is_admin());
create policy "tpl read" on templates for select using (auth.uid() is not null);
create policy "tpl admin" on templates for all using (is_admin()) with check (is_admin());
create policy "tpli read" on template_items for select using (auth.uid() is not null);
create policy "tpli admin" on template_items for all using (is_admin()) with check (is_admin());
create policy "tplv admin" on template_versions for all using (is_admin()) with check (is_admin());
create policy "own projects" on projects for all using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "own plans" on project_plans for all using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "own items" on checklist_items for all using (user_id=auth.uid()) with check (user_id=auth.uid());

-- עותק עצמאי של תבנית בתוך פרויקט
create or replace function add_plan_from_template(p_project uuid, p_template uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare pid uuid; tname text; r record; idmap jsonb := '{}'::jsonb; nid uuid;
begin
 if not exists(select 1 from projects where id=p_project and user_id=auth.uid()) then raise exception 'forbidden'; end if;
 select name into tname from templates where id=p_template;
 insert into project_plans(project_id,user_id,name,template_id) values (p_project,auth.uid(),tname,p_template) returning id into pid;
 for r in with recursive t as (select *,0 d from template_items where template_id=p_template and parent_id is null union all select i.*,t.d+1 from template_items i join t on i.parent_id=t.id) select * from t order by d,position loop
  insert into checklist_items(plan_id,user_id,parent_id,title,explanation,position) values (pid,auth.uid(),(idmap->>r.parent_id::text)::uuid,r.title,r.explanation,r.position) returning id into nid;
  idmap := idmap || jsonb_build_object(r.id::text, nid);
 end loop; return pid; end $$;

-- תוכן ראשוני
do $$ declare t_id uuid; n int := 0; tpl record; it text; k int; begin
for tpl in select * from (values
('תכנית רעיונית',array['שם הפרויקט וכותרת','מפת התמצאות','ניתוח מצב קיים','עקרונות התכנון','חלוקה לאזורים','סכמת תנועה','חומריות ואופי המקום']),
('תכנית פיתוח כללית להיתר',array['גבולות שטח התכנון','ייעודי שטחים','דרכים ושבילים','מפלסים עיקריים','קירות ותמיכות','שטחים מרוצפים','שטחים מגוננים','פתרונות ניקוז עקרוניים','מקרא וסימונים','כותרת, קנה מידה וצפון']),
('תכנית פיתוח מפורטת לביצוע',array['מידות ומרחקים','מפלסים סופיים','שיפועים ואחוזי שיפוע','סימון ריצופים וחומרים','פריסת אבני שפה','קירות ומדרגות','רמפות','סימון פרטי פיתוח והפניות','ניקוז ונקודות גובה','מקרא והערות לביצוע']),
('תכנית צמחייה',array['סימון עצים קיימים לשימור ולעקירה','מיקום עצים חדשים','סימון שיחים ובני שיח','סימון צמחי כיסוי','סימון מדשאות','מקרא צמחייה','שמות עבריים ושמות מדעיים','כמויות לכל מין','גודל מיכל','מרווחי שתילה','התאמה לתנאי האתר']),
('תכנית השקיה',array['חלוקת אזורי השקיה','סימון קווי השקיה','מיקום מגופים','סימון טפטוף וממטרות','קוטר צנרת','מיקום ראש מערכת','מקרא ורשימת ציוד','התאמה לתכנית הצמחייה']),
('תכנית תאורה',array['מיקום גופי תאורה','סוגי גופים וסימונם','גובהי התקנה','מעגלים וקבוצות הפעלה','הזנות ונקודות חשמל','מקרא גופי תאורה','התאמה לתכנית הפיתוח']),
('תכנית פריסת ריצופים',array['חלוקה לסוגי ריצוף','כיווני פריסה','מידות ודוגמאות פריסה','סימון מפגשי חומרים','רוחבי מישקים','מקרא חומרים','הפניות לפרטי ביצוע']),
('תכנית פרטים',array['מספור פרטים','קנה מידה לכל פרט','מידות וגבהים','סוגי חומרים וגמרים','שכבות ומבנה','פרטי חיבור ועיגון','הערות ביצוע'])
) as v(name,items) loop
 n:=n+1; insert into templates(name,position) values (tpl.name,n) returning id into t_id; k:=0;
 foreach it in array tpl.items loop k:=k+1; insert into template_items(template_id,title,position) values (t_id,it,k); end loop;
end loop; end $$;
-- אחרי שנרשמת באפליקציה, הפעילי כדי להפוך למנהלת (החליפי מייל):
-- update profiles set role='admin' where email='YOUR@EMAIL.COM';
