import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";

import { JpSentencesService } from "./jp-sentences.service";
import { JpApiKeyGuard } from "./guards/jp-api-key.guard";
import { PaginationDto } from "./dto/pagination.dto";
import { BulkInsertDto } from "./dto/bulk-insert.dto";

@Controller("jp-sentences")
@UseGuards(JpApiKeyGuard)
export class JpSentencesController {
  constructor(
    private readonly jpSentencesService: JpSentencesService,
  ) {}

  @Get()
  getAllPrompts() {
    return this.jpSentencesService.getAllPrompts();
  }

  @Get("paginated")
  getPromptsPaginated(@Query() query: PaginationDto) {
    return this.jpSentencesService.getPromptsPaginated(query);
  }

  @Post("bulk")
  bulkInsertPrompts(@Body() body: BulkInsertDto) {
    return this.jpSentencesService.bulkInsertPrompts(
      body.prompts,
    );
  }

  @Delete("prompt/:id")
  deletePrompt(@Param("id", ParseIntPipe) id: number) {
    return this.jpSentencesService.deletePrompt(id);
  }

  @Delete("variation/:id")
  deleteVariation(@Param("id", ParseIntPipe) id: number) {
    return this.jpSentencesService.deleteVariation(id);
  }
}
