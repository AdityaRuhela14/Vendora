import OutboxEvent from '../models/OutboxEvent.js';

/** Adds a domain event to the transactional outbox. */
export async function addOutbox(session, { eventType, aggregateType, aggregateId, payload = {} }) {
  const [doc] = await OutboxEvent.create(
    [
      {
        eventType,
        aggregateType,
        aggregateId: String(aggregateId),
        payload,
        status: 'pending',
        availableAt: new Date(),
      },
    ],
    session ? { session } : {},
  );
  return doc;
}
