import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Param,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CaptureService, TransformOptions } from './capture.service';
import { CreateCaptureDto } from './dto/create-capture.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';

@UseGuards(JwtAuthGuard)
@Controller('capture')
export class CaptureController {
  constructor(private readonly captureService: CaptureService) {}

  @Get('tasks/active')
  getActiveTasks(@CurrentUser() user: any) {
    return this.captureService.getActiveTasks(user.userId);
  }

  @Post('tasks/:jobId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelTask(@Param('jobId') jobId: string, @CurrentUser() user: any) {
    return this.captureService.cancelTask(jobId, user.userId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  create(@Body() createCaptureDto: CreateCaptureDto, @CurrentUser() user: any) {
    return this.captureService.create(createCaptureDto, user.userId);
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  update(@Param('id') id: string, @Body() updateCaptureDto: Partial<CreateCaptureDto>, @CurrentUser() user: any) {
    return this.captureService.update(id, updateCaptureDto, user.userId);
  }

  /** Lightweight title-only rename — does NOT trigger re-processing */
  @Patch(':id/title')
  @HttpCode(HttpStatus.OK)
  renameTitle(
    @Param('id') id: string,
    @Body('title') title: string,
    @CurrentUser() user: any,
  ) {
    if (!title?.trim()) throw new BadRequestException('Title cannot be empty');
    return this.captureService.renameArtifact(id, title.trim(), user.userId);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads',
        filename: (req, file, cb) => {
          const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
          cb(null, file.fieldname + '-' + uniqueSuffix + extname(file.originalname));
        },
      }),
    }),
  )
  @HttpCode(HttpStatus.ACCEPTED)
  uploadFile(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: any) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }

    let type = 'TEXT';
    if (file.mimetype === 'application/pdf') {
      type = 'PDF';
    } else if (file.mimetype.startsWith('image/')) {
      type = 'IMAGE';
    }

    const dto: CreateCaptureDto = {
      type,
      content: file.path,
      sourceUrl: file.originalname,
    };

    return this.captureService.create(dto, user.userId);
  }

  @Post(':id/translate')
  async translateToEnglish(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body('model') model: string | undefined,
    @Query('stream') stream: string | undefined,
    @Query('async') asyncMode: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (asyncMode === 'true') {
      const queued = await this.captureService.enqueueTransform(id, user.userId, 'TRANSLATE', model);
      res.status(HttpStatus.ACCEPTED).json(queued);
      return;
    }

    await this.handleTransformRequest(req, res, stream === 'true', (options) =>
      this.captureService.translateArtifactToEnglish(id, user.userId, { ...options, model }),
    );
  }

  @Post(':id/format')
  async formatDocument(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body('model') model: string | undefined,
    @Query('stream') stream: string | undefined,
    @Query('async') asyncMode: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (asyncMode === 'true') {
      const queued = await this.captureService.enqueueTransform(id, user.userId, 'FORMAT', model);
      res.status(HttpStatus.ACCEPTED).json(queued);
      return;
    }

    await this.handleTransformRequest(req, res, stream === 'true', (options) =>
      this.captureService.formatArtifactDocument(id, user.userId, { ...options, model }),
    );
  }

  @Post(':id/summary')
  async generateSummary(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body('model') model?: string,
  ) {
    return this.captureService.generateArtifactSummary(id, user.userId, model);
  }

  @Delete(':id')
  async deleteArtifact(@Param('id') id: string, @CurrentUser() user: any) {
    return this.captureService.deleteArtifact(id, user.userId);
  }

  private async handleTransformRequest(
    req: Request,
    res: Response,
    useSse: boolean,
    executor: (options: TransformOptions) => Promise<any>,
  ) {
    req.setTimeout(0);
    res.setTimeout(0);

    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableFinished) {
        clientDisconnected = true;
      }
    });

    if (useSse) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
    }

    try {
      const updatedArtifact = await executor({
        shouldAbort: () => clientDisconnected,
        onProgress: useSse
          ? (progress) => {
              if (!clientDisconnected && !res.writableEnded) {
                res.write(`data: ${JSON.stringify({ type: 'progress', ...progress })}\n\n`);
              }
            }
          : undefined,
      });

      if (clientDisconnected || res.writableEnded) return;

      if (useSse) {
        res.write(`data: ${JSON.stringify({ type: 'done', artifact: updatedArtifact })}\n\n`);
        res.end();
      } else {
        res.status(HttpStatus.OK).json(updatedArtifact);
      }
    } catch (err: any) {
      if (clientDisconnected || res.writableEnded) return;

      const statusCode = typeof err?.getStatus === 'function' ? err.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      const message = err?.message || 'Document processing failed';

      if (useSse) {
        res.write(`data: ${JSON.stringify({ type: 'error', message })}\n\n`);
        res.end();
      } else {
        res.status(statusCode).json({ statusCode, message });
      }
    }
  }
}
