-- Scratch-database seed for the merchant end-to-end run. Test data only.
TRUNCATE partner_transactions, partner_offers, partner_branches, partner_members, partners,
  smart_cards, student_profiles, users RESTART IDENTITY CASCADE;

-- Password for every test account: Test@12345
\set pwhash '$2b$10$3y5Fn.CP/KC5DRFNNzVsDeu0QvH0ihVyChyh8SNbiLMAz5sEq61u6G'

INSERT INTO users (id, email, password_hash, full_name, role, status, is_email_verified, is_password_set)
VALUES
 ('a0000000-0000-4000-8000-000000000001', 'owner@cafe.test',   :'pwhash', 'Cafe Owner',   'partner',     'active', true, true),
 ('a0000000-0000-4000-8000-000000000002', 'staff@cafe.test',   :'pwhash', 'Cafe Staff',   'partner',     'active', true, true),
 ('a0000000-0000-4000-8000-000000000003', 'student@test.test', :'pwhash', 'Test Student',  'student',     'active', true, true),
 ('a0000000-0000-4000-8000-000000000004', 'admin@ssc.test',    :'pwhash', 'Store Admin',  'super_admin', 'active', true, true);

INSERT INTO partners (id, business_name, business_type, province, region, district, tehsil, place, address_line,
  public_phone, public_email, owner_full_name, owner_cnic, owner_mobile, discount_percent, commission_percent, status, approved_at)
VALUES ('b0000000-0000-4000-8000-000000000001', 'Test Cafe', 'restaurant', 'Punjab', 'Lahore Division', 'Lahore',
  'Lahore City', 'Gulberg', '12 Main Boulevard', '03001234567', 'cafe@test.test', 'Cafe Owner', '3520212345671',
  '03001234567', 5, 5, 'approved', now());

INSERT INTO partner_members (partner_id, user_id, member_role) VALUES
 ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'admin'),
 ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'manager');

INSERT INTO partner_branches (id, partner_id, name, district, address_line, is_active) VALUES
 ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Gulberg outlet', 'Lahore', '12 Main Boulevard', true),
 ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'DHA outlet', 'Lahore', '5 Phase 5', true);

-- Staff member is assigned to the Gulberg outlet.
UPDATE partner_members SET branch_id = 'c0000000-0000-4000-8000-000000000001'
WHERE user_id = 'a0000000-0000-4000-8000-000000000002';

-- Standard offer (5% everywhere) and a Gulberg-only lunch deal (10%).
INSERT INTO partner_offers (partner_id, branch_id, name, discount_type, value, min_bill_amount, priority, status) VALUES
 ('b0000000-0000-4000-8000-000000000001', NULL, 'Standard discount', 'percent', 5, 0, 0, 'active'),
 ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Lunch deal', 'percent', 10, 0, 0, 'active');

INSERT INTO student_profiles (id, user_id, student_id_number)
VALUES ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'STU-TEST-1');

INSERT INTO smart_cards (student_profile_id, card_number, qr_token, status, issued_at, expires_at)
VALUES
 ('d0000000-0000-4000-8000-000000000001', '7727010300000999', 'QRTEST0001', 'active', now(), now() + interval '1 year'),
 ('d0000000-0000-4000-8000-000000000001', '7727010300000998', 'QRTEST0002', 'active', now(), now() + interval '1 year');
