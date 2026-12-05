import {
  Body,
  Controller,
  Get,
  Ip,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { Request } from "express";
import { SafeUser } from "prisma/safe-user.select";
import { CurrentUser } from "src/auth/decorators/current-user.decorator";
import { Roles } from "src/auth/decorators/roles.decorator";
import { JwtGuard } from "src/auth/guards/jwt.guard";
import { OptionalJwtGuard } from "src/auth/guards/optional-jwt.guard";
import { RolesGuard } from "src/auth/guards/roles.guard";
import { Throttle } from "@nestjs/throttler";
import { ContactService } from "./contact.service";
import { CreateContactTicketDto } from "./dto/create-contact-ticket.dto";
import { CreateTicketResponseDto } from "./dto/create-ticket-response.dto";
import { GetTicketsFilterDto } from "./dto/get-tickets-filter.dto";
import { UpdateTicketDto } from "./dto/update-ticket.dto";

@ApiTags("Contact & Support Tickets")
@Controller("contact")
export class ContactController {
  constructor(private readonly contactService: ContactService) {}

  @Post()
  @UseGuards(OptionalJwtGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: "Submit a public contact message or issue ticket",
    description:
      "Public endpoint for inquiries or issue reporting. If user is authenticated via cookie/token, their account is automatically linked.",
  })
  @ApiCreatedResponse({
    description: "Support ticket created successfully",
    schema: {
      example: {
        success: true,
        message: "Thank you for contacting Mokushi support...",
        ticketNumber: "MK-261205-A1B2",
        ticketId: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
      },
    },
  })
  async submitContact(
    @Body() dto: CreateContactTicketDto,
    @CurrentUser() user?: SafeUser,
    @Req() req?: Request,
    @Ip() ip?: string,
  ) {
    const userId = (user as any)?.id || (user as any)?.userId || (user as any)?.sub || null;
    const userAgent = req?.headers ? (req.headers["user-agent"] as string) : undefined;

    return this.contactService.createContactTicket(dto, userId, ip, userAgent);
  }

  @Get("my-tickets")
  @UseGuards(JwtGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Get current user's submitted support tickets",
    description:
      "Allows logged in users to check status and replies for their previous tickets.",
  })
  @ApiOkResponse({ description: "List of user's support tickets" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  async getMyTickets(@CurrentUser() user: SafeUser) {
    const userId = (user as any)?.id || (user as any)?.userId || (user as any)?.sub;
    return this.contactService.getUserTickets(userId);
  }

  // ================= ADMIN TICKET ENDPOINTS =================

  @Get("admin/tickets/stats")
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Admin: Get support ticket summary statistics",
    description:
      "Returns metrics for open, in-progress, resolved, payment issues, and high priority tickets.",
  })
  @ApiOkResponse({ description: "Support ticket metrics" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden - Admin access required" })
  async adminGetStats() {
    return this.contactService.adminGetTicketStats();
  }

  @Get("admin/tickets")
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Admin: View all support tickets with filtering and pagination",
  })
  @ApiOkResponse({ description: "Tickets list returned successfully" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden - Admin access required" })
  async adminGetTickets(@Query() filter: GetTicketsFilterDto) {
    return this.contactService.adminGetTickets(filter);
  }

  @Get("admin/tickets/:id")
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Admin: Get specific ticket details by ID or ticketNumber",
  })
  @ApiOkResponse({ description: "Ticket details returned successfully" })
  @ApiNotFoundResponse({ description: "Ticket not found" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden - Admin access required" })
  async adminGetTicketById(@Param("id") id: string) {
    return this.contactService.adminGetTicketById(id);
  }

  @Patch("admin/tickets/:id")
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Admin: Update ticket status, priority, admin notes, or assignment",
  })
  @ApiOkResponse({ description: "Ticket updated successfully" })
  @ApiNotFoundResponse({ description: "Ticket not found" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden - Admin access required" })
  async adminUpdateTicket(
    @Param("id") id: string,
    @Body() dto: UpdateTicketDto,
  ) {
    return this.contactService.adminUpdateTicket(id, dto);
  }

  @Post("admin/tickets/:id/responses")
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: "Admin: Add a reply or internal note to a ticket",
  })
  @ApiCreatedResponse({ description: "Response added successfully" })
  @ApiNotFoundResponse({ description: "Ticket not found" })
  @ApiUnauthorizedResponse({ description: "Unauthorized" })
  @ApiForbiddenResponse({ description: "Forbidden - Admin access required" })
  async adminAddResponse(
    @Param("id") id: string,
    @Body() dto: CreateTicketResponseDto,
    @CurrentUser() user: SafeUser,
  ) {
    const adminId = (user as any)?.id || (user as any)?.userId || (user as any)?.sub;
    return this.contactService.adminAddResponse(id, adminId, dto);
  }
}
