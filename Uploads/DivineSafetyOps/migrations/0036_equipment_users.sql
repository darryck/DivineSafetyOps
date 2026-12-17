PRAGMA foreign_keys = ON;

-- Who uses a piece of equipment: a department, a job type, or a job type in one department. The training linked to that
-- equipment is assigned to them. Replaces the plain link between a job type and its equipment.
CREATE TABLE IF NOT EXISTS training_equipment_users (
  id TEXT PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES training_equipment(id) ON DELETE CASCADE,
  department_id TEXT REFERENCES departments(id),
  job_type_id TEXT REFERENCES training_job_types(id),
  CHECK (department_id IS NOT NULL OR job_type_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_equipment_users_once ON training_equipment_users(equipment_id, COALESCE(department_id, ''), COALESCE(job_type_id, ''));
CREATE INDEX IF NOT EXISTS idx_equipment_users_department ON training_equipment_users(department_id);
CREATE INDEX IF NOT EXISTS idx_equipment_users_job_type ON training_equipment_users(job_type_id);
INSERT INTO training_equipment_users (id, equipment_id, job_type_id) SELECT lower(hex(randomblob(16))), equipment_id, job_type_id FROM training_job_type_equipment;
DROP TABLE training_job_type_equipment;
