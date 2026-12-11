-- A member may only ever add a PENDING UPI-intent record for themselves. Nothing else, and no paid status.
drop policy if exists payments_member_upi_ins on payments;
create policy payments_member_upi_ins on payments for insert
  with check (gym_id = my_gym_id() and member_id = my_member_id() and my_role() = 'member'
    and status = 'pending' and provider = 'upi_intent' and amount_paise > 0);
