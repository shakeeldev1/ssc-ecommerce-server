-- Test accounts for the support-ticket end-to-end run. Test data only. Passwords are set afterwards.
INSERT INTO users (id, email, password_hash, full_name, role, status, is_email_verified, is_password_set, permissions)
VALUES
 ('e0000000-0000-4000-8000-000000000001', 'support@ssc.test', 'x', 'Support Agent', 'staff', 'active', true, true, '["support"]'::jsonb),
 ('e0000000-0000-4000-8000-000000000002', 'noperm@ssc.test',  'x', 'Staff No Perm', 'staff', 'active', true, true, '[]'::jsonb),
 ('e0000000-0000-4000-8000-000000000003', 'other@test.test',  'x', 'Other Student', 'student', 'active', true, true, '[]'::jsonb)
ON CONFLICT (email) DO UPDATE SET status = 'active', is_email_verified = true, is_password_set = true, permissions = EXCLUDED.permissions, role = EXCLUDED.role;
