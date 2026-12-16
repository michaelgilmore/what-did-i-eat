import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';

/** Enough of DynamoDB, in memory, for the commands that FoodStore sends. */
export class FakeDb {
  readonly items = new Map<string, Record<string, any>>();
  /** Small, so that tests cover reading more than one page. */
  pageSize = 2;

  private key = (k: any) => `${k.userId}/${k.entryId}`;

  private put(item: any) {
    // Drops undefined, as removeUndefinedValues does.
    this.items.set(this.key(item), JSON.parse(JSON.stringify(item)));
  }

  send = (async (command: any) => {
    const input = command.input;
    if (command instanceof TransactWriteCommand) {
      for (const { Put } of input.TransactItems) this.put(Put.Item);
      return {};
    }
    if (command instanceof GetCommand) return { Item: this.items.get(this.key(input.Key)) };
    if (command instanceof PutCommand) {
      if (!this.items.has(this.key(input.Item))) throw new Error('ConditionalCheckFailed');
      this.put(input.Item);
      return {};
    }
    if (command instanceof DeleteCommand) {
      const Attributes = this.items.get(this.key(input.Key));
      this.items.delete(this.key(input.Key));
      return { Attributes };
    }
    if (command instanceof QueryCommand) {
      const v = input.ExpressionAttributeValues;
      const all = [...this.items.values()]
        .filter((i) => i.userId === v[':user'])
        .filter((i) => i.eatenAt >= v[':start'] && i.eatenAt <= v[':end'])
        .sort((a, b) => (a.eatenAt < b.eatenAt ? -1 : 1));
      const from = input.ExclusiveStartKey?.offset ?? 0;
      const to = from + this.pageSize;
      return {
        Items: all.slice(from, to),
        LastEvaluatedKey: to < all.length ? { offset: to } : undefined,
      };
    }
    throw new Error(`Unexpected command ${command.constructor.name}`);
  }) as any;
}
