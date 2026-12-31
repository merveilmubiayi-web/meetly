import { FraudService } from './fraud.service';

describe('FraudService', () => {
  const db = { user: { findUnique: jest.fn() }, fraudAlert: { count: jest.fn() } };
  const service = new FraudService(db as never, { get: () => undefined } as never);

  it('bloque un compte neuf ou trop signalé, laisse passer les autres', async () => {
    db.fraudAlert.count.mockResolvedValue(0);
    db.user.findUnique.mockResolvedValue({ createdAt: new Date() });
    await expect(service.assertAllowed('u')).rejects.toThrow('indisponibles');
    db.user.findUnique.mockResolvedValue({ createdAt: new Date(0) });
    await expect(service.assertAllowed('u')).resolves.toBeUndefined();
    db.fraudAlert.count.mockResolvedValue(5);
    await expect(service.assertAllowed('u')).rejects.toThrow('indisponibles');
  });
});
