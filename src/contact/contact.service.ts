import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  Prisma,
  TicketPriority,
  TicketSenderType,
  TicketStatus,
  TicketTopic,
} from "@prisma/client";
import * as crypto from "crypto";
import { DatabaseService } from "src/database/database.service";
import { CreateContactTicketDto } from "./dto/create-contact-ticket.dto";
import { CreateTicketResponseDto } from "./dto/create-ticket-response.dto";
import { GetTicketsFilterDto } from "./dto/get-tickets-filter.dto";
import { UpdateTicketDto } from "./dto/update-ticket.dto";

@Injectable()
export class ContactService {
  constructor(private readonly databaseService: DatabaseService) {}

  /**
   * Generates a unique, human-friendly ticket number such as MK-261205-A1B2
   */
  private async generateTicketNumber(): Promise<string> {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const dateStr = `${yy}${mm}${dd}`;

    for (let i = 0; i < 5; i++) {
      const randomSuffix = crypto.randomBytes(2).toString("hex").toUpperCase();
      const ticketNumber = `MK-${dateStr}-${randomSuffix}`;

      const existing = await this.databaseService.supportTicket.findUnique({
        where: { ticketNumber },
        select: { id: true },
      });

      if (!existing) {
        return ticketNumber;
      }
    }

    // Fallback if multiple collisions occur
    const extendedRandom = crypto.randomBytes(4).toString("hex").toUpperCase();
    return `MK-${dateStr}-${extendedRandom}`;
  }

  /**
   * Public contact message submission
   */
  async createContactTicket(
    dto: CreateContactTicketDto,
    userId?: string | null,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const ticketNumber = await this.generateTicketNumber();

    // Auto-elevate priority for payment/billing issues
    const priority =
      dto.topic === TicketTopic.PAYMENT
        ? TicketPriority.HIGH
        : TicketPriority.MEDIUM;

    const tranId =
      dto.topic === TicketTopic.PAYMENT && dto.tranId
        ? dto.tranId.trim()
        : null;

    const ticket = await this.databaseService.supportTicket.create({
      data: {
        ticketNumber,
        name: dto.name.trim(),
        email: dto.email.trim().toLowerCase(),
        topic: dto.topic,
        tranId,
        message: dto.message.trim(),
        priority,
        userId: userId || null,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
      },
    });

    return {
      success: true,
      message:
        "Thank you for contacting Mokushi support. Your ticket has been created and our team will get back to you shortly.",
      ticketNumber: ticket.ticketNumber,
      ticketId: ticket.id,
    };
  }

  /**
   * Admin: List tickets with filtering, search, and pagination
   */
  async adminGetTickets(filter: GetTicketsFilterDto) {
    const {
      status,
      topic,
      priority,
      assignedToId,
      search,
      skip = 0,
      take = 20,
    } = filter;

    const where: Prisma.SupportTicketWhereInput = {};

    if (status) where.status = status;
    if (topic) where.topic = topic;
    if (priority) where.priority = priority;
    if (assignedToId) where.assignedToId = assignedToId;

    if (search && search.trim()) {
      const cleanSearch = search.trim();
      where.OR = [
        { ticketNumber: { contains: cleanSearch } },
        { email: { contains: cleanSearch } },
        { name: { contains: cleanSearch } },
        { tranId: { contains: cleanSearch } },
        { message: { contains: cleanSearch } },
      ];
    }

    const [tickets, total] = await Promise.all([
      this.databaseService.supportTicket.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              picture: true,
            },
          },
          assignedTo: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
          _count: {
            select: { responses: true },
          },
        },
      }),
      this.databaseService.supportTicket.count({ where }),
    ]);

    return {
      tickets,
      total,
      skip,
      take,
    };
  }

  /**
   * Admin: Summary statistics for support tickets
   */
  async adminGetTicketStats() {
    const [
      total,
      open,
      inProgress,
      resolved,
      closed,
      paymentIssues,
      urgentOrHigh,
    ] = await Promise.all([
      this.databaseService.supportTicket.count(),
      this.databaseService.supportTicket.count({
        where: { status: TicketStatus.OPEN },
      }),
      this.databaseService.supportTicket.count({
        where: { status: TicketStatus.IN_PROGRESS },
      }),
      this.databaseService.supportTicket.count({
        where: { status: TicketStatus.RESOLVED },
      }),
      this.databaseService.supportTicket.count({
        where: { status: TicketStatus.CLOSED },
      }),
      this.databaseService.supportTicket.count({
        where: {
          topic: TicketTopic.PAYMENT,
          status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] },
        },
      }),
      this.databaseService.supportTicket.count({
        where: {
          priority: { in: [TicketPriority.HIGH, TicketPriority.URGENT] },
          status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] },
        },
      }),
    ]);

    return {
      total,
      open,
      inProgress,
      resolved,
      closed,
      paymentIssues,
      urgentOrHigh,
    };
  }

  /**
   * Admin: Retrieve detailed ticket by ID or Ticket Number, including matched transaction if applicable
   */
  async adminGetTicketById(id: string) {
    const ticket = await this.databaseService.supportTicket.findFirst({
      where: {
        OR: [{ id }, { ticketNumber: id }],
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            picture: true,
            role: true,
            createdAt: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
          },
        },
        responses: {
          orderBy: { createdAt: "asc" },
          include: {
            author: {
              select: {
                id: true,
                fullName: true,
                email: true,
                role: true,
              },
            },
          },
        },
      },
    });

    if (!ticket) {
      throw new NotFoundException(`Ticket '${id}' not found`);
    }

    // If transaction ID is provided, look up matched payment transaction
    let matchedTransaction: any = null;
    if (ticket.tranId) {
      matchedTransaction = await this.databaseService.transaction.findFirst({
        where: { tranId: ticket.tranId },
        select: {
          id: true,
          tranId: true,
          amount: true,
          currency: true,
          status: true,
          planToBuy: true,
          paymentMethod: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    }

    return {
      ...ticket,
      matchedTransaction,
    };
  }

  /**
   * Admin: Update ticket status, priority, admin notes, or assignment
   */
  async adminUpdateTicket(id: string, dto: UpdateTicketDto) {
    const existing = await this.databaseService.supportTicket.findFirst({
      where: {
        OR: [{ id }, { ticketNumber: id }],
      },
      select: { id: true, status: true, resolvedAt: true },
    });

    if (!existing) {
      throw new NotFoundException(`Ticket '${id}' not found`);
    }

    const data: Prisma.SupportTicketUpdateInput = {};

    if (dto.status !== undefined) {
      data.status = dto.status;

      // Handle resolvedAt auto-stamping
      if (dto.status === TicketStatus.RESOLVED && !existing.resolvedAt) {
        data.resolvedAt = new Date();
      } else if (
        dto.status !== TicketStatus.RESOLVED &&
        dto.status !== TicketStatus.CLOSED &&
        existing.resolvedAt
      ) {
        data.resolvedAt = null;
      }
    }

    if (dto.priority !== undefined) {
      data.priority = dto.priority;
    }

    if (dto.adminNotes !== undefined) {
      data.adminNotes = dto.adminNotes.trim();
    }

    if (dto.assignedToId !== undefined) {
      if (!dto.assignedToId || dto.assignedToId.trim() === "") {
        data.assignedTo = { disconnect: true };
      } else {
        const assignedUser = await this.databaseService.user.findUnique({
          where: { id: dto.assignedToId },
          select: { id: true, role: true },
        });

        if (!assignedUser) {
          throw new BadRequestException("Assigned user does not exist");
        }

        data.assignedTo = { connect: { id: dto.assignedToId } };
      }
    }

    return this.databaseService.supportTicket.update({
      where: { id: existing.id },
      data,
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Admin: Add a reply or internal note to a ticket
   */
  async adminAddResponse(
    ticketId: string,
    authorId: string,
    dto: CreateTicketResponseDto,
  ) {
    const ticket = await this.databaseService.supportTicket.findFirst({
      where: {
        OR: [{ id: ticketId }, { ticketNumber: ticketId }],
      },
      select: { id: true, status: true },
    });

    if (!ticket) {
      throw new NotFoundException(`Ticket '${ticketId}' not found`);
    }

    const response = await this.databaseService.ticketResponse.create({
      data: {
        ticketId: ticket.id,
        authorId,
        senderType: TicketSenderType.ADMIN,
        message: dto.message.trim(),
        isInternal: Boolean(dto.isInternal),
      },
      include: {
        author: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
          },
        },
      },
    });

    // Auto-advance OPEN ticket to IN_PROGRESS when admin responds
    if (ticket.status === TicketStatus.OPEN) {
      await this.databaseService.supportTicket.update({
        where: { id: ticket.id },
        data: { status: TicketStatus.IN_PROGRESS },
      });
    }

    return response;
  }

  /**
   * Authenticated user: View their submitted tickets
   */
  async getUserTickets(userId: string) {
    const tickets = await this.databaseService.supportTicket.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        ticketNumber: true,
        topic: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        resolvedAt: true,
        message: true,
        responses: {
          where: { isInternal: false }, // Never expose internal admin notes to user
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            message: true,
            senderType: true,
            createdAt: true,
          },
        },
      },
    });

    return tickets;
  }
}
