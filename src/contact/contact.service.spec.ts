import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import {
  TicketPriority,
  TicketSenderType,
  TicketStatus,
  TicketTopic,
} from "@prisma/client";
import { DatabaseService } from "src/database/database.service";
import { ContactService } from "./contact.service";

describe("ContactService", () => {
  let service: ContactService;
  let databaseService: any;

  beforeEach(async () => {
    databaseService = {
      supportTicket: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      ticketResponse: {
        create: jest.fn(),
      },
      transaction: {
        findFirst: jest.fn(),
      },
      user: {
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContactService,
        {
          provide: DatabaseService,
          useValue: databaseService,
        },
      ],
    }).compile();

    service = module.get<ContactService>(ContactService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("createContactTicket", () => {
    it("should create a general ticket with MEDIUM priority and null tranId", async () => {
      databaseService.supportTicket.findUnique.mockResolvedValue(null);
      databaseService.supportTicket.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: "ticket-123", ...data }),
      );

      const result = await service.createContactTicket(
        {
          name: "  Taro Yamada  ",
          email: "  TARO@EXAMPLE.COM ",
          topic: TicketTopic.FEEDBACK,
          message: "Great application for JLPT preparation!",
        },
        null,
        "127.0.0.1",
        "Mozilla/5.0",
      );

      expect(databaseService.supportTicket.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: "Taro Yamada",
          email: "taro@example.com",
          topic: TicketTopic.FEEDBACK,
          priority: TicketPriority.MEDIUM,
          tranId: null,
          userId: null,
          ipAddress: "127.0.0.1",
          userAgent: "Mozilla/5.0",
        }),
      });

      expect(result.success).toBe(true);
      expect(result.ticketNumber).toMatch(/^MK-\d{6}-[A-F0-9]{4}$/);
      expect(result.ticketId).toBe("ticket-123");
    });

    it("should create a payment ticket with HIGH priority and trimmed tranId", async () => {
      databaseService.supportTicket.findUnique.mockResolvedValue(null);
      databaseService.supportTicket.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: "ticket-payment", ...data }),
      );

      const result = await service.createContactTicket(
        {
          name: "Sakura Kinomoto",
          email: "sakura@example.com",
          topic: TicketTopic.PAYMENT,
          tranId: "  MK_1792591875425_1568  ",
          message: "I paid but my N5 bundle is not active yet.",
        },
        "user-uuid-1",
      );

      expect(databaseService.supportTicket.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: "Sakura Kinomoto",
          email: "sakura@example.com",
          topic: TicketTopic.PAYMENT,
          priority: TicketPriority.HIGH,
          tranId: "MK_1792591875425_1568",
          userId: "user-uuid-1",
        }),
      });

      expect(result.success).toBe(true);
      expect(result.ticketId).toBe("ticket-payment");
    });
  });

  describe("adminGetTickets", () => {
    it("should query tickets with filters and pagination", async () => {
      databaseService.supportTicket.findMany.mockResolvedValue([
        { id: "t1", ticketNumber: "MK-261205-0001" },
      ]);
      databaseService.supportTicket.count.mockResolvedValue(1);

      const result = await service.adminGetTickets({
        status: TicketStatus.OPEN,
        topic: TicketTopic.PAYMENT,
        priority: TicketPriority.HIGH,
        search: "sakura",
        skip: 0,
        take: 10,
      });

      expect(databaseService.supportTicket.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: TicketStatus.OPEN,
            topic: TicketTopic.PAYMENT,
            priority: TicketPriority.HIGH,
            OR: expect.arrayContaining([
              { name: { contains: "sakura" } },
              { email: { contains: "sakura" } },
            ]),
          }),
          skip: 0,
          take: 10,
        }),
      );

      expect(result.total).toBe(1);
      expect(result.tickets).toHaveLength(1);
    });
  });

  describe("adminGetTicketStats", () => {
    it("should return aggregated counts across statuses and topics", async () => {
      databaseService.supportTicket.count
        .mockResolvedValueOnce(50) // total
        .mockResolvedValueOnce(20) // open
        .mockResolvedValueOnce(15) // inProgress
        .mockResolvedValueOnce(10) // resolved
        .mockResolvedValueOnce(5) // closed
        .mockResolvedValueOnce(8) // paymentIssues
        .mockResolvedValueOnce(12); // urgentOrHigh

      const stats = await service.adminGetTicketStats();

      expect(stats).toEqual({
        total: 50,
        open: 20,
        inProgress: 15,
        resolved: 10,
        closed: 5,
        paymentIssues: 8,
        urgentOrHigh: 12,
      });
    });
  });

  describe("adminGetTicketById", () => {
    it("should throw NotFoundException if ticket not found", async () => {
      databaseService.supportTicket.findFirst.mockResolvedValue(null);

      await expect(service.adminGetTicketById("unknown-id")).rejects.toThrow(
        NotFoundException,
      );
    });

    it("should return ticket and matched transaction if tranId exists", async () => {
      databaseService.supportTicket.findFirst.mockResolvedValue({
        id: "t1",
        ticketNumber: "MK-261205-0001",
        tranId: "MK_TRAN_999",
      });
      databaseService.transaction.findFirst.mockResolvedValue({
        tranId: "MK_TRAN_999",
        amount: 1500,
        status: "SUCCESS",
      });

      const ticket = await service.adminGetTicketById("t1");

      expect(ticket.id).toBe("t1");
      expect(ticket.matchedTransaction).toBeDefined();
      expect(ticket.matchedTransaction.status).toBe("SUCCESS");
    });
  });

  describe("adminUpdateTicket", () => {
    it("should set resolvedAt when status changed to RESOLVED", async () => {
      databaseService.supportTicket.findFirst.mockResolvedValue({
        id: "t1",
        status: TicketStatus.OPEN,
        resolvedAt: null,
      });
      databaseService.supportTicket.update.mockImplementation(({ data }) =>
        Promise.resolve({ id: "t1", ...data }),
      );

      const updated = await service.adminUpdateTicket("t1", {
        status: TicketStatus.RESOLVED,
      });

      expect(databaseService.supportTicket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: TicketStatus.RESOLVED,
            resolvedAt: expect.any(Date),
          }),
        }),
      );
      expect(updated.status).toBe(TicketStatus.RESOLVED);
    });

    it("should reset resolvedAt when reopened from RESOLVED to IN_PROGRESS", async () => {
      databaseService.supportTicket.findFirst.mockResolvedValue({
        id: "t1",
        status: TicketStatus.RESOLVED,
        resolvedAt: new Date("2026-12-01"),
      });
      databaseService.supportTicket.update.mockImplementation(({ data }) =>
        Promise.resolve({ id: "t1", ...data }),
      );

      await service.adminUpdateTicket("t1", {
        status: TicketStatus.IN_PROGRESS,
      });

      expect(databaseService.supportTicket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: TicketStatus.IN_PROGRESS,
            resolvedAt: null,
          }),
        }),
      );
    });

    it("should throw BadRequestException if assignedToId user does not exist", async () => {
      databaseService.supportTicket.findFirst.mockResolvedValue({
        id: "t1",
        status: TicketStatus.OPEN,
      });
      databaseService.user.findUnique.mockResolvedValue(null);

      await expect(
        service.adminUpdateTicket("t1", {
          assignedToId: "non-existent-user",
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("adminAddResponse", () => {
    it("should create response and advance OPEN status to IN_PROGRESS", async () => {
      databaseService.supportTicket.findFirst.mockResolvedValue({
        id: "t1",
        status: TicketStatus.OPEN,
      });
      databaseService.ticketResponse.create.mockResolvedValue({
        id: "resp-1",
        message: "We have resolved this for you.",
        isInternal: false,
      });

      const response = await service.adminAddResponse("t1", "admin-1", {
        message: "We have resolved this for you.",
        isInternal: false,
      });

      expect(databaseService.ticketResponse.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            ticketId: "t1",
            authorId: "admin-1",
            senderType: TicketSenderType.ADMIN,
            isInternal: false,
          }),
        }),
      );

      expect(databaseService.supportTicket.update).toHaveBeenCalledWith({
        where: { id: "t1" },
        data: { status: TicketStatus.IN_PROGRESS },
      });

      expect(response.id).toBe("resp-1");
    });
  });

  describe("getUserTickets", () => {
    it("should fetch user's tickets and exclude internal notes", async () => {
      databaseService.supportTicket.findMany.mockResolvedValue([
        { id: "t1", ticketNumber: "MK-261205-0001", responses: [] },
      ]);

      const tickets = await service.getUserTickets("user-123");

      expect(databaseService.supportTicket.findMany).toHaveBeenCalledWith({
        where: { userId: "user-123" },
        orderBy: { createdAt: "desc" },
        select: expect.objectContaining({
          responses: {
            where: { isInternal: false },
            orderBy: { createdAt: "asc" },
            select: expect.any(Object),
          },
        }),
      });

      expect(tickets).toHaveLength(1);
    });
  });
});
