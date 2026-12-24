import { Injectable } from '@nestjs/common';
import { IsArray, IsInt, IsObject, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class SyncEventDto {
  @IsString()
  eventId!: string;

  @IsString()
  idempotencyKey!: string;

  @IsString()
  organizationId!: string;

  @IsString()
  branchId!: string;

  @IsString()
  eventType!: string;

  @IsObject()
  payload!: Record<string, unknown>;
}

export class PushBatchDto {
  @IsString()
  organizationId!: string;

  @IsString()
  branchId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SyncEventDto)
  events!: SyncEventDto[];
}

export class PullQueryDto {
  @IsString()
  organizationId!: string;

  @IsInt()
  @Min(0)
  @Type(() => Number)
  sinceSeq = 0;
}

@Injectable()
export class SyncService {
  // In-memory idempotency ledger scaffold; production wires directly to PostgreSQL pool
  // with SET LOCAL app.current_org_id = $1 (RLS enforced).
  private readonly processedKeys = new Map<string, number>();
  private readonly log: Array<SyncEventDto & { seq: number; receivedAt: string }> = [];
  private seq = 0;

  pushBatch(batch: PushBatchDto) {
    const accepted: string[] = [];
    const duplicates: string[] = [];
    const conflicts: Array<{ eventId: string; reason: string }> = [];

    for (const evt of batch.events) {
      if (evt.organizationId !== batch.organizationId || evt.branchId !== batch.branchId) {
        conflicts.push({ eventId: evt.eventId, reason: 'Tenant or branch scope mismatch' });
        continue;
      }
      const scopedKey = `${evt.organizationId}:${evt.idempotencyKey}`;
      if (this.processedKeys.has(scopedKey)) {
        duplicates.push(evt.eventId);
        continue;
      }
      this.seq += 1;
      this.processedKeys.set(scopedKey, this.seq);
      this.log.push({ ...evt, seq: this.seq, receivedAt: new Date().toISOString() });
      accepted.push(evt.eventId);
    }

    return {
      accepted,
      duplicates,
      conflicts,
      cursorSeq: this.seq,
      serverTime: new Date().toISOString(),
    };
  }

  pullDelta(organizationId: string, sinceSeq: number) {
    const events = this.log.filter(
      (e) => e.organizationId === organizationId && e.seq > sinceSeq,
    );
    const tenantCursor = events.length > 0 ? events[events.length - 1].seq : sinceSeq;
    return {
      events,
      cursorSeq: tenantCursor,
    };
  }
}
