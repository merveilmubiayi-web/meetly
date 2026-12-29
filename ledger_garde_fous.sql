-- PROPOSITION testée sur une branche Neon temporaire (2026-12-28). À placer à la fin de la migration Prisma qui crée les tables.
alter table ledger_accounts
  add constraint ledger_balance_positive check (kind in ('PLATFORM_REVENUE','PAYMENT_CLEARING') or balance_micros >= 0),
  add constraint ledger_owner check (
    case when kind::text like 'USER\_%' then owner_user_id is not null and owner_key = owner_user_id::text
         else owner_user_id is null end);
alter table ledger_entries add constraint ledger_amount_nonzero check (amount_micros <> 0);

create function ledger_forbid() returns trigger language plpgsql as $$
begin raise exception 'Registre immuable : corriger par une transaction inverse'; end $$;

create trigger ledger_tx_immutable before update or delete on ledger_transactions for each row execute function ledger_forbid();
create trigger ledger_entry_immutable before update or delete on ledger_entries for each row execute function ledger_forbid();
create trigger ledger_account_no_delete before delete on ledger_accounts for each row execute function ledger_forbid();
create trigger ledger_tx_no_truncate before truncate on ledger_transactions execute function ledger_forbid();
create trigger ledger_entry_no_truncate before truncate on ledger_entries execute function ledger_forbid();

-- Le solde ne change que par l'ajout d'une écriture.
create function ledger_apply_entry() returns trigger language plpgsql as $$
begin
  update ledger_accounts set balance_micros = balance_micros + new.amount_micros where id = new.account_id;
  return new;
end $$;
create trigger ledger_apply after insert on ledger_entries for each row execute function ledger_apply_entry();

create function ledger_guard_account() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.balance_micros <> 0 then raise exception 'Un compte commence à zéro'; end if;
  elsif pg_trigger_depth() < 2
     or (new.id, new.kind, new.owner_key, new.owner_user_id, new.currency)
        is distinct from (old.id, old.kind, old.owner_key, old.owner_user_id, old.currency) then
    raise exception 'Modification directe d''un compte interdite';
  end if;
  return new;
end $$;
create trigger ledger_account_guard before insert or update on ledger_accounts for each row execute function ledger_guard_account();

-- Vérifié au COMMIT : nombre d'écritures annoncé, somme nulle, une seule devise.
create function ledger_check_balanced() returns trigger language plpgsql as $$
declare tx uuid; expected int; n int; total numeric; currencies int;
begin
  if tg_table_name = 'ledger_entries' then tx := new.transaction_id; else tx := new.id; end if;
  select entry_count into expected from ledger_transactions where id = tx;
  select count(*), coalesce(sum(e.amount_micros),0), count(distinct a.currency)
    into n, total, currencies
    from ledger_entries e join ledger_accounts a on a.id = e.account_id
   where e.transaction_id = tx;
  if n < 2 or n <> expected or total <> 0 or currencies <> 1 then
    raise exception 'Transaction % déséquilibrée', tx;
  end if;
  return null;
end $$;
create constraint trigger ledger_entry_balanced after insert on ledger_entries
  deferrable initially deferred for each row execute function ledger_check_balanced();
create constraint trigger ledger_tx_balanced after insert on ledger_transactions
  deferrable initially deferred for each row execute function ledger_check_balanced();
