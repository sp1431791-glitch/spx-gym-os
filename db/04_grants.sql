grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on audit_logs from authenticated;
revoke all on webhook_events, member_counters from authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke select (secret_ciphertext) on integration_settings from authenticated;
revoke select on integration_settings from authenticated;
grant select (id,gym_id,provider,enabled,public_config,updated_at) on integration_settings to authenticated;
grant execute on function my_gym_id(), my_role(), my_member_id(), next_member_code(uuid) to authenticated;
