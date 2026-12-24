# 04 — Offline-First & Event-Based Synchronization Architecture

## 1. Core Guarantees

- **Local-First Commit**: Every POS sale, stock receipt, prescription dispense, cashbox movement, and journal entry commits atomically to local SQLite first — never blocking on internet availability.
- **Zero Blind Last-Write-Wins**: Financial transactions, posted journal entries, and stock movements are **immutable append-only events**. Corrections happen strictly via reversal or adjustment entries.
- **Idempotency Everywhere**: Every mutation carries a client-generated UUIDv7 `event_id` and deterministic `idempotency_key`. Duplicate deliveries to the cloud API return the original acknowledgment safely.

## 2. Transactional Outbox Pattern

Within a single SQLite transaction:
1. Validate business invariants (e.g., balanced journal entry, sufficient batch stock or authorized override, valid active shift).
2. Insert domain record(s).
3. Insert immutable `audit_logs` row chained to prior hash.
4. Insert `sync_outbox` event with `status = 'pending'`, `event_type`, `aggregate_id`, `payload_json`, and `idempotency_key`.

## 3. Reconnection & Retry Strategy

```text
pending ──(upload batch HTTPS)──► inflight ──(200 OK / dup-ack)──► synced
                                     │
                             (network / 5xx error)
                                     ▼
                           retry_wait (bounded backoff:
                           5s → 15s → 45s → 2m → 10m cap)
                                     │
                              (409 conflict)
                                     ▼
                           conflict (flagged in UI;
                           human review required)
```

- Bounded exponential backoff with jitter prevents battery/bandwidth storms on unstable Sudanese mobile or satellite links.
- Maximum payload batching with gzip compression minimizes bandwidth consumption.
- Local sync worker resumes safely after Windows restarts without losing `inflight` events (startup recovery resets orphaned `inflight` records back to `pending`).

## 4. Conflict Detection Matrix

| Data Domain | Conflict Strategy | Automatic Resolution? |
| :--- | :--- | :--- |
| Posted sales invoices | Append-only by unique `event_id` & offline receipt series | Yes (union, no overwrite) |
| Stock movements / batches | Append-only ledger; negative stock alert raised if concurrent depletion | Partial (reconcile flagged to Inventory Manager) |
| Journal entries / accounting | Immutable posted entries; adjustments via reversing entry | Never overwritten; Accountant reviews variance |
| Product catalog / prices | Versioned optimistic concurrency (`expected_version`) | Conflict surfaced for Branch/Org Admin comparison |
| Customer / supplier contact | Field-level timestamped merge with full audit diff | Non-financial fields only; credit limits require review |
| Deletions | Soft-delete tombstones (`deleted_at`, `deleted_by`) | Stale offline nodes can never resurrect deleted records |
