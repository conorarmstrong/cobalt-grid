import type { AuditEntry, ColumnKey, RowId } from './types.js';

export interface GovernedProposal {
  id: string;
  actorLabel: string;
  summary: string;
  changes: Array<{ rowId: RowId; colKey: ColumnKey; before: unknown; after: unknown }>;
  status: 'pending' | 'approved' | 'rejected' | 'rolled-back';
  createdAt: number;
}

type ProposalChange = GovernedProposal['changes'][number];

function cloneChanges(changes: ProposalChange[]): ProposalChange[] {
  return changes.map((c) => ({ ...c }));
}

function cloneEntry(e: AuditEntry): AuditEntry {
  return { ...e, changes: cloneChanges(e.changes) };
}

function cloneProposal(p: GovernedProposal): GovernedProposal {
  return { ...p, changes: cloneChanges(p.changes) };
}

/**
 * Audit Trail & Governed AI Mutation Manager.
 * Records every user/AI/system change and supports human-in-the-loop
 * dry-run proposals, approval, rejection, and one-click rollback.
 * Everything handed out (log entries, proposals) is a copy, so callers cannot
 * rewrite history by mutating what they receive.
 */
export class AuditGovernanceManager {
  private log: AuditEntry[] = [];
  private proposals = new Map<string, GovernedProposal>();
  private seq = 0;

  private nextId(prefix: string): string {
    return `${prefix}-${Date.now()}-${++this.seq}-${Math.random().toString(36).slice(2, 7)}`;
  }

  public record(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
    const full: AuditEntry = {
      ...entry,
      changes: cloneChanges(entry.changes ?? []),
      id: this.nextId('audit'),
      timestamp: Date.now(),
    };
    this.log.push(full);
    return cloneEntry(full);
  }

  public getLog(): AuditEntry[] {
    return this.log.map(cloneEntry);
  }

  /**
   * Point every logged change and every proposal at a new row key, so rollback and
   * approval still find the row after `GridEngine.replaceRowId`. Returns how many
   * changes were rewritten.
   */
  public replaceRowId(oldId: RowId, newId: RowId): number {
    let count = 0;
    const swap = (changes: ProposalChange[]) => {
      for (const c of changes) {
        if (c.rowId === oldId) {
          c.rowId = newId;
          count++;
        }
      }
    };
    for (const entry of this.log) swap(entry.changes);
    for (const prop of this.proposals.values()) swap(prop.changes);
    return count;
  }

  public createAIProposal(
    actorLabel: string,
    summary: string,
    changes: GovernedProposal['changes']
  ): GovernedProposal {
    const proposal: GovernedProposal = {
      id: this.nextId('prop'),
      actorLabel,
      summary,
      changes: cloneChanges(changes),
      status: 'pending',
      createdAt: Date.now(),
    };
    this.proposals.set(proposal.id, proposal);
    this.record({
      actor: 'ai',
      actorLabel,
      action: 'ai-proposal',
      summary,
      changes: proposal.changes,
      approved: false,
    });
    return cloneProposal(proposal);
  }

  public getProposals(): GovernedProposal[] {
    return Array.from(this.proposals.values()).map(cloneProposal);
  }

  /** Applies changes in order. If one throws, already-applied ones are undone and the error is rethrown. */
  private applyAll(
    changes: ProposalChange[],
    pick: 'after' | 'before',
    applyChange: (rowId: RowId, colKey: ColumnKey, value: unknown) => void
  ): void {
    const other = pick === 'after' ? 'before' : 'after';
    const done: ProposalChange[] = [];
    try {
      for (const ch of changes) {
        applyChange(ch.rowId, ch.colKey, ch[pick]);
        done.push(ch);
      }
    } catch (err) {
      for (let i = done.length - 1; i >= 0; i--) {
        try {
          applyChange(done[i].rowId, done[i].colKey, done[i][other]);
        } catch {
          // best effort revert
        }
      }
      throw err;
    }
  }

  public approveProposal(
    proposalId: string,
    applyChange: (rowId: RowId, colKey: ColumnKey, value: unknown) => void
  ): boolean {
    const prop = this.proposals.get(proposalId);
    if (!prop || prop.status !== 'pending') return false;

    this.applyAll(prop.changes, 'after', applyChange);
    prop.status = 'approved';
    this.record({
      actor: 'user',
      actorLabel: `Approved ${prop.actorLabel}`,
      action: 'ai-approved',
      summary: `Approved: ${prop.summary}`,
      changes: prop.changes,
      approved: true,
    });
    return true;
  }

  /** Rejects a pending proposal without applying anything. */
  public rejectProposal(proposalId: string): boolean {
    const prop = this.proposals.get(proposalId);
    if (!prop || prop.status !== 'pending') return false;
    prop.status = 'rejected';
    this.record({
      actor: 'user',
      actorLabel: `Rejected ${prop.actorLabel}`,
      action: 'ai-rejected',
      summary: `Rejected: ${prop.summary}`,
      changes: prop.changes,
      approved: false,
    });
    return true;
  }

  public rollbackProposal(
    proposalId: string,
    applyChange: (rowId: RowId, colKey: ColumnKey, value: unknown) => void
  ): boolean {
    const prop = this.proposals.get(proposalId);
    if (!prop || prop.status !== 'approved') return false;

    // Reverse order so several edits to the same cell restore the original value.
    this.applyAll(prop.changes.slice().reverse(), 'before', applyChange);
    prop.status = 'rolled-back';
    this.record({
      actor: 'user',
      actorLabel: `Rolled back ${prop.actorLabel}`,
      action: 'ai-rolled-back',
      summary: `Rolled back: ${prop.summary}`,
      changes: prop.changes,
      rolledBack: true,
    });
    return true;
  }
}
