import { Test, TestingModule } from "@nestjs/testing";
import { TicketPriority, TicketStatus, TicketTopic } from "@prisma/client";
import { ContactController } from "./contact.controller";
import { ContactService } from "./contact.service";

describe("ContactController", () => {
  let controller: ContactController;
  let contactService: any;

  beforeEach(async () => {
    contactService = {
      createContactTicket: jest.fn(),
      getUserTickets: jest.fn(),
      adminGetTicketStats: jest.fn(),
      adminGetTickets: jest.fn(),
      adminGetTicketById: jest.fn(),
      adminUpdateTicket: jest.fn(),
      adminAddResponse: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContactController],
      providers: [
        {
          provide: ContactService,
          useValue: contactService,
        },
      ],
    }).compile();

    controller = module.get<ContactController>(ContactController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  describe("submitContact", () => {
    it("should forward payload and request metadata to contactService", async () => {
      contactService.createContactTicket.mockResolvedValue({
        success: true,
        ticketNumber: "MK-261205-A1B2",
      });

      const dto = {
        name: "Kenji Sato",
        email: "kenji@example.com",
        topic: TicketTopic.ACCOUNT,
        message: "I cannot reset my password.",
      };

      const mockReq = {
        headers: { "user-agent": "JestTestRunner" },
      } as any;

      const user = { id: "user-123" } as any;

      const response = await controller.submitContact(
        dto,
        user,
        mockReq,
        "192.168.1.1",
      );

      expect(contactService.createContactTicket).toHaveBeenCalledWith(
        dto,
        "user-123",
        "192.168.1.1",
        "JestTestRunner",
      );
      expect(response.ticketNumber).toBe("MK-261205-A1B2");
    });
  });

  describe("getMyTickets", () => {
    it("should fetch tickets for the authenticated user", async () => {
      contactService.getUserTickets.mockResolvedValue([
        { id: "t1", ticketNumber: "MK-261205-0001" },
      ]);

      const result = await controller.getMyTickets({ id: "user-123" } as any);

      expect(contactService.getUserTickets).toHaveBeenCalledWith("user-123");
      expect(result).toHaveLength(1);
    });
  });

  describe("adminGetStats", () => {
    it("should fetch ticket statistics", async () => {
      contactService.adminGetTicketStats.mockResolvedValue({
        total: 10,
        open: 5,
      });

      const result = await controller.adminGetStats();

      expect(contactService.adminGetTicketStats).toHaveBeenCalled();
      expect(result.total).toBe(10);
    });
  });

  describe("adminGetTickets", () => {
    it("should forward filter params to contactService", async () => {
      contactService.adminGetTickets.mockResolvedValue({
        tickets: [],
        total: 0,
      });

      const filter = {
        status: TicketStatus.OPEN,
        skip: 0,
        take: 20,
      };

      const result = await controller.adminGetTickets(filter);

      expect(contactService.adminGetTickets).toHaveBeenCalledWith(filter);
      expect(result.total).toBe(0);
    });
  });

  describe("adminGetTicketById", () => {
    it("should fetch ticket by id", async () => {
      contactService.adminGetTicketById.mockResolvedValue({
        id: "t1",
        ticketNumber: "MK-261205-0001",
      });

      const result = await controller.adminGetTicketById("t1");

      expect(contactService.adminGetTicketById).toHaveBeenCalledWith("t1");
      expect(result.id).toBe("t1");
    });
  });

  describe("adminUpdateTicket", () => {
    it("should update ticket details", async () => {
      contactService.adminUpdateTicket.mockResolvedValue({
        id: "t1",
        status: TicketStatus.RESOLVED,
      });

      const dto = { status: TicketStatus.RESOLVED };
      const result = await controller.adminUpdateTicket("t1", dto);

      expect(contactService.adminUpdateTicket).toHaveBeenCalledWith("t1", dto);
      expect(result.status).toBe(TicketStatus.RESOLVED);
    });
  });

  describe("adminAddResponse", () => {
    it("should add admin response with admin user ID", async () => {
      contactService.adminAddResponse.mockResolvedValue({
        id: "resp-1",
        message: "Resolved",
      });

      const dto = { message: "Resolved", isInternal: false };
      const user = { id: "admin-456" } as any;

      const result = await controller.adminAddResponse("t1", dto, user);

      expect(contactService.adminAddResponse).toHaveBeenCalledWith(
        "t1",
        "admin-456",
        dto,
      );
      expect(result.id).toBe("resp-1");
    });
  });
});
