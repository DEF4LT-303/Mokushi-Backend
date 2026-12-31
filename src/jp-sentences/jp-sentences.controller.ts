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
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";

import { JpSentencesService } from "./jp-sentences.service";
import { JpApiKeyGuard } from "./guards/jp-api-key.guard";
import { PaginationDto } from "./dto/pagination.dto";
import { BulkInsertDto } from "./dto/bulk-insert.dto";

@ApiTags("JP Sentences")
@ApiSecurity("jp-api-key")
@ApiUnauthorizedResponse({ description: "Invalid or missing x-api-key header" })
@ApiServiceUnavailableResponse({
  description: "Japanese sentences API key is not configured on the server",
})
@Controller("jp-sentences")
@UseGuards(JpApiKeyGuard)
export class JpSentencesController {
  constructor(
    private readonly jpSentencesService: JpSentencesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: "List all Japanese sentence prompts with their ordered variations",
  })
  @ApiOkResponse({
    description: "Array of prompts and their variations ordered newest first",
  })
  getAllPrompts() {
    return this.jpSentencesService.getAllPrompts();
  }

  @Get("paginated")
  @ApiOperation({
    summary:
      "Search and paginate Japanese sentence prompts across English, Japanese, romaji, and meaning",
  })
  @ApiOkResponse({
    description: "Paginated prompt list with total count and hasMore flag",
  })
  @ApiBadRequestResponse({ description: "Invalid pagination or search query" })
  getPromptsPaginated(@Query() query: PaginationDto) {
    return this.jpSentencesService.getPromptsPaginated(query);
  }

  @Post("bulk")
  @ApiOperation({
    summary:
      "Bulk import prompts and their Japanese variations (idempotent, skips duplicates)",
  })
  @ApiCreatedResponse({
    description:
      "Import summary with counts of newly inserted prompts and variations",
  })
  @ApiBadRequestResponse({ description: "Validation failed for bulk payload" })
  bulkInsertPrompts(@Body() body: BulkInsertDto) {
    return this.jpSentencesService.bulkInsertPrompts(body.prompts);
  }

  @Delete("prompt/:id")
  @ApiOperation({
    summary: "Delete a prompt and cascade-delete all of its variations",
  })
  @ApiParam({
    name: "id",
    type: Number,
    description: "Positive integer ID of the prompt to delete",
    example: 1,
  })
  @ApiOkResponse({ description: "Prompt and its variations deleted" })
  @ApiBadRequestResponse({ description: "Invalid positive integer ID" })
  @ApiNotFoundResponse({ description: "Prompt not found" })
  deletePrompt(@Param("id", ParseIntPipe) id: number) {
    return this.jpSentencesService.deletePrompt(id);
  }

  @Delete("variation/:id")
  @ApiOperation({
    summary: "Delete a single Japanese variation by ID",
  })
  @ApiParam({
    name: "id",
    type: Number,
    description: "Positive integer ID of the variation to delete",
    example: 42,
  })
  @ApiOkResponse({ description: "Variation deleted" })
  @ApiBadRequestResponse({ description: "Invalid positive integer ID" })
  @ApiNotFoundResponse({ description: "Variation not found" })
  deleteVariation(@Param("id", ParseIntPipe) id: number) {
    return this.jpSentencesService.deleteVariation(id);
  }
}
