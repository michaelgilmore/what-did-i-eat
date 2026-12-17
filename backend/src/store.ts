import {
  DeleteCommand,
  type DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Meal = (typeof MEALS)[number];

export interface FoodEntry {
  entryId: string;
  /** YYYY-MM-DD in the user's own time zone. */
  date: string;
  /** HH:MM (24-hour). Absent when the user didn't say. */
  time?: string;
  meal: Meal;
  food: string;
  quantity?: number;
  unit?: string;
  calories?: number;
  proteinGrams?: number;
  carbsGrams?: number;
  fatGrams?: number;
  /** True when the nutrition numbers are a guess, not from a label or the user. */
  nutritionEstimated?: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

/** Sort key of the byEatenAt index. Entries with no time sort first in their day. */
const eatenAt = (e: FoodEntry) => (e.time ? `${e.date}T${e.time}` : e.date);

const toItem = (userId: string, e: FoodEntry) => ({ ...e, userId, eatenAt: eatenAt(e) });

function fromItem(item: Record<string, unknown>): FoodEntry {
  const { userId: _userId, eatenAt: _eatenAt, ...entry } = item;
  return entry as unknown as FoodEntry;
}

/** Where a page of the log ended. */
export interface Position {
  entryId: string;
  eatenAt: string;
}

/** Food log of one user. Every call is limited to that user's partition. */
export class FoodStore {
  constructor(
    private readonly db: Pick<DynamoDBDocumentClient, 'send'>,
    private readonly table: string,
    private readonly userId: string,
  ) {}

  /** Saves all entries or none of them. */
  async add(entries: FoodEntry[]): Promise<void> {
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: entries.map((e) => ({
          Put: { TableName: this.table, Item: toItem(this.userId, e) },
        })),
      }),
    );
  }

  /** Saves an entry unless its id is taken. Returns whether it was saved. */
  async create(entry: FoodEntry): Promise<boolean> {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: toItem(this.userId, entry),
          ConditionExpression: 'attribute_not_exists(entryId)',
        }),
      );
      return true;
    } catch (error) {
      if ((error as Error).name === 'ConditionalCheckFailedException') return false;
      throw error;
    }
  }

  async get(entryId: string): Promise<FoodEntry | undefined> {
    const out = await this.db.send(
      new GetCommand({
        TableName: this.table,
        Key: { userId: this.userId, entryId },
        ConsistentRead: true,
      }),
    );
    return out.Item && fromItem(out.Item);
  }

  /** One page of the whole log, newest day first. */
  async page(
    limit: number,
    after?: Position,
  ): Promise<{ entries: FoodEntry[]; next?: Position }> {
    const out = await this.db.send(
      new QueryCommand({
        TableName: this.table,
        IndexName: 'byEatenAt',
        KeyConditionExpression: 'userId = :user',
        ExpressionAttributeValues: { ':user': this.userId },
        ScanIndexForward: false,
        Limit: limit,
        ConsistentRead: true,
        // The user always comes from the sign-in, never from the position.
        ExclusiveStartKey: after && { ...after, userId: this.userId },
      }),
    );
    const last = out.LastEvaluatedKey;
    return {
      entries: (out.Items ?? []).map(fromItem),
      next: last && { entryId: last.entryId, eatenAt: last.eatenAt },
    };
  }

  async list(startDate: string, endDate: string): Promise<FoodEntry[]> {
    const entries: FoodEntry[] = [];
    let next: Record<string, unknown> | undefined;
    do {
      const out = await this.db.send(
        new QueryCommand({
          TableName: this.table,
          IndexName: 'byEatenAt',
          KeyConditionExpression: 'userId = :user AND eatenAt BETWEEN :start AND :end',
          ExpressionAttributeValues: {
            ':user': this.userId,
            ':start': startDate,
            ':end': `${endDate}T99`, // after every HH:MM of the last day
          },
          ConsistentRead: true,
          ExclusiveStartKey: next,
        }),
      );
      entries.push(...(out.Items ?? []).map(fromItem));
      next = out.LastEvaluatedKey;
    } while (next);
    return entries;
  }

  /** Overwrites an existing entry. Throws if it was deleted in the meantime. */
  async replace(entry: FoodEntry): Promise<void> {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: toItem(this.userId, entry),
        ConditionExpression: 'attribute_exists(entryId)',
      }),
    );
  }

  /** Returns the deleted entry, or undefined if there was none. */
  async remove(entryId: string): Promise<FoodEntry | undefined> {
    const out = await this.db.send(
      new DeleteCommand({
        TableName: this.table,
        Key: { userId: this.userId, entryId },
        ReturnValues: 'ALL_OLD',
      }),
    );
    return out.Attributes && fromItem(out.Attributes);
  }
}
