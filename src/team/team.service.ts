import { Injectable, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "src/database/database.service";
import { CreateTeamMemberDto } from "./dto/create-team-member.dto";
import { UpdateTeamMemberDto } from "./dto/update-team-member.dto";

@Injectable()
export class TeamService {
  constructor(private readonly db: DatabaseService) {}

  async findAll(includeInactive = false) {
    return this.db.teamMember.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    });
  }

  async findOne(id: string) {
    const member = await this.db.teamMember.findUnique({ where: { id } });
    if (!member) {
      throw new NotFoundException(`Team member '${id}' not found`);
    }
    return member;
  }

  async create(dto: CreateTeamMemberDto) {
    return this.db.teamMember.create({ data: dto });
  }

  async update(id: string, dto: UpdateTeamMemberDto) {
    await this.findOne(id);
    return this.db.teamMember.update({
      where: { id },
      data: dto,
    });
  }

  async remove(id: string) {
    await this.findOne(id);
    return this.db.teamMember.delete({ where: { id } });
  }
}
