-- RR-57 (Apple App Review Guideline 5.1.2(i), from the mobile app thread): a member gives explicit permission before any of their data goes to the AI provider.
-- Kept in the append-only consent_records history as channel ai_assistant; the latest row for the member decides.
alter table consent_records drop constraint consent_records_channel_check;
alter table consent_records add constraint consent_records_channel_check check (channel in ('email','sms','push','marketing_email','marketing_sms','crm_followup','sponsor_share','contact_share','analytics','ai_assistant'));
select app.grant_runtime();
