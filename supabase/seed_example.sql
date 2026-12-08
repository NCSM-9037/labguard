-- Optional sample data for testing Feature 1 (run AFTER 001_feature1_core.sql)
-- Note: Replace the computer machine_token_hash with SHA-256 of your own secret token!
-- Example token: 'dev-lab-pc-01-secret' -> SHA-256 can be generated with our setup script or PowerShell.

insert into public.batches (name) values
  ('CS-2026-Batch-A'),
  ('CS-2026-Batch-B')
on conflict (name) do nothing;

insert into public.students (batch_id, roll_no, full_name)
select b.id, v.roll_no, v.full_name
from public.batches b
join (values
  ('CS-2026-Batch-A', 'CS01', 'Aarav Sharma'),
  ('CS-2026-Batch-A', 'CS02', 'Priya Nair'),
  ('CS-2026-Batch-A', 'CS03', 'Rohan Verma'),
  ('CS-2026-Batch-B', 'CS101', 'Ananya Patel'),
  ('CS-2026-Batch-B', 'CS102', 'Karthik Rao')
) as v(batch_name, roll_no, full_name) on b.name = v.batch_name
on conflict (batch_id, roll_no) do nothing;
