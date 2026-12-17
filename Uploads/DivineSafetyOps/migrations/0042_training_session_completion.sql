-- Which sign-in with a code finished the training. Only that one can take it back, when somebody finished it under another person's name.
ALTER TABLE training_link_sessions ADD COLUMN completed_at TEXT;
UPDATE training_link_sessions SET completed_at=(SELECT ta.completed_at FROM training_assignments ta WHERE ta.id=training_link_sessions.assignment_id)
WHERE EXISTS (SELECT 1 FROM training_assignments ta WHERE ta.id=training_link_sessions.assignment_id AND ta.signed_via='LINK' AND ta.completed_at BETWEEN training_link_sessions.created_at AND training_link_sessions.expires_at)
  AND NOT EXISTS (SELECT 1 FROM training_link_sessions later WHERE later.assignment_id=training_link_sessions.assignment_id AND later.created_at>training_link_sessions.created_at);
