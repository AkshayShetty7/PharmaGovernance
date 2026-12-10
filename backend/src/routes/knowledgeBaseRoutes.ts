import { Router } from "express";
import { z } from "zod";
import {
  getDocumentContent,
  getFolders,
  getIndexEvents,
  getOneFolder,
  postChat,
  patchFolder,
  postDocumentIndex,
  postDocuments,
  putDocumentFile,
  postFolder,
  postIndex,
  removeDocument,
  removeFolder,
} from "../controllers/knowledgeBaseController.js";
import { kbChatLimiter, kbUploadLimiter } from "../middleware/rateLimit.js";
import { uploadKbFiles } from "../middleware/uploadDocuments.js";
import { validate } from "../middleware/validateRequest.js";

const uuid = z.string().uuid();
const folderSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a folder name").max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    productId: uuid.nullable().optional(),
  })
  .strict();
const folderPatchSchema = folderSchema.partial().strict();
const indexSchema = z.object({ reindexAll: z.boolean().optional() }).strict();
const chatSchema = z
  .object({
    folderId: uuid,
    content: z.string().trim().min(1, "Type a question").max(4000),
    history: z
      .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(12000) }).strict())
      .max(20)
      .optional(),
  })
  .strict();

export const knowledgeBaseRoutes = Router();

knowledgeBaseRoutes.get("/folders", getFolders);
knowledgeBaseRoutes.post("/folders", validate(folderSchema), postFolder);
knowledgeBaseRoutes.get("/folders/:folderId", getOneFolder);
knowledgeBaseRoutes.patch("/folders/:folderId", validate(folderPatchSchema), patchFolder);
knowledgeBaseRoutes.delete("/folders/:folderId", removeFolder);

knowledgeBaseRoutes.post("/folders/:folderId/documents", kbUploadLimiter, uploadKbFiles, postDocuments);
knowledgeBaseRoutes.get("/documents/:documentId/file", getDocumentContent);
knowledgeBaseRoutes.put("/documents/:documentId/file", kbUploadLimiter, uploadKbFiles, putDocumentFile);
knowledgeBaseRoutes.post("/documents/:documentId/index", postDocumentIndex);
knowledgeBaseRoutes.delete("/documents/:documentId", removeDocument);

knowledgeBaseRoutes.post("/folders/:folderId/index", validate(indexSchema), postIndex);
knowledgeBaseRoutes.get("/folders/:folderId/index/events", getIndexEvents);

knowledgeBaseRoutes.post("/chat", kbChatLimiter, validate(chatSchema), postChat);
