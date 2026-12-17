alter table consent_records drop constraint consent_records_channel_check;
alter table consent_records add constraint consent_records_channel_check check (channel in ('email','sms','push','marketing_email','marketing_sms','crm_followup','sponsor_share','contact_share','analytics')) not valid;
