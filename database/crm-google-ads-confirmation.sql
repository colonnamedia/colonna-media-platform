begin;
alter table public.crm_inquiries
 add column if not exists interest_confirmed_at timestamptz,
 add column if not exists confirmation_method text check (confirmation_method in ('email','call','form')),
 add column if not exists confirmation_details jsonb not null default '{}';
create or replace function public.crm_confirm_ads_interest(inquiry_id uuid, details jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare saved public.crm_inquiries;
begin
 update public.crm_inquiries set interest_confirmed_at=now(),confirmation_method=details->>'method',confirmation_details=details
 where id=inquiry_id and form_id='google-ads-offer-inquiry' and archived_at is null and interest_confirmed_at is null
 returning * into saved;
 if saved.id is null then
   select * into saved from public.crm_inquiries where id=inquiry_id and form_id='google-ads-offer-inquiry' and archived_at is null;
   if saved.id is null then return null; end if;
   return jsonb_build_object('method',saved.confirmation_method,'already_confirmed',true);
 end if;
 insert into public.crm_events(entity,entity_id,event,actor,details)
 values('inquiry',saved.id,'interest_confirmed','prospect',jsonb_build_object('method',saved.confirmation_method));
 return jsonb_build_object('method',saved.confirmation_method,'already_confirmed',false);
end $$;
revoke all on function public.crm_confirm_ads_interest(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.crm_confirm_ads_interest(uuid,jsonb) to service_role;
commit;
