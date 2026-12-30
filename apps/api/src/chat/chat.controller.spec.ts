import { ChatController } from './chat.controller';

describe('ChatController', () => {
  let controller: ChatController;
  let prisma: any;
  let llmService: any;

  beforeEach(() => {
    prisma = {
      chatSession: {
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 'sess-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      chatMessage: {
        create: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ preferences: 'Prefer concise examples.' }),
      },
    };
    llmService = {
      chatWithTools: jest.fn().mockResolvedValue('Here is a grounded answer.'),
    };
    controller = new ChatController(llmService, prisma);
  });

  it('rejects writing into another user chat session', async () => {
    prisma.chatSession.findUnique.mockResolvedValueOnce({ id: 'sess-other', userId: 'user-2' });
    const res = {
      headersSent: false,
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    } as any;

    await controller.chat('Hello', [], 'sess-other', false, { userId: 'user-1' }, res);
    expect(llmService.chatWithTools).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('loads bounded DB history, filters errors, injects preferences, and persists answer', async () => {
    prisma.chatSession.findUnique.mockResolvedValueOnce({ id: 'sess-1', userId: 'user-1' });
    prisma.chatMessage.findMany.mockResolvedValueOnce([
      { role: 'user', content: 'New follow-up question' },
      { role: 'assistant', content: 'Previous valid answer' },
      { role: 'assistant', content: '**System Error:** failed' },
      { role: 'user', content: 'Original question' },
    ]);

    const writes: string[] = [];
    const res = {
      headersSent: true,
      setHeader: jest.fn(),
      flushHeaders: jest.fn(),
      write: jest.fn((chunk: string) => writes.push(chunk)),
      end: jest.fn(),
    } as any;

    await controller.chat(
      'New follow-up question',
      [],
      'sess-1',
      true,
      { userId: 'user-1' },
      res,
    );

    const passedMessages = llmService.chatWithTools.mock.calls[0][2];
    expect(passedMessages[0].role).toBe('system');
    expect(passedMessages[0].content).toContain('FORCE WEB SEARCH IS ON');
    expect(passedMessages[0].content).toContain('Prefer concise examples.');
    expect(passedMessages.some((m: any) => m.content.includes('**System Error:**'))).toBe(false);
    expect(passedMessages.some((m: any) => m.content === 'Original question')).toBe(true);
    expect(prisma.chatMessage.create).toHaveBeenCalledWith({
      data: { sessionId: 'sess-1', role: 'assistant', content: 'Here is a grounded answer.' },
    });
    expect(res.end).toHaveBeenCalled();
  });
});
