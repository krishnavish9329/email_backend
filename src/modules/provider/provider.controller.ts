import { Request, Response } from 'express';
import { sendSuccess } from '../../common/errors/error-handler';
import {
  CreateProviderBody,
  ProviderIdParams,
  ProviderSlugParams,
  ResolveProviderQuery,
  UpdateProviderBody,
} from './provider.schemas';
import { ProviderService } from './provider.service';

export class ProviderController {
  constructor(private readonly providerService: ProviderService) {}

  list = async (_req: Request, res: Response): Promise<void> => {
    const providers = await this.providerService.listActiveProviders();
    sendSuccess(res, providers);
  };

  getBySlug = async (req: Request, res: Response): Promise<void> => {
    const { slug } = req.params as ProviderSlugParams;
    const provider = await this.providerService.getProviderBySlug(slug);
    sendSuccess(res, provider);
  };

  resolve = async (req: Request, res: Response): Promise<void> => {
    const { email } = req.query as ResolveProviderQuery;
    const provider = await this.providerService.resolveByEmail(email);
    sendSuccess(res, provider);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as CreateProviderBody;
    const provider = await this.providerService.createProvider(body);
    sendSuccess(res, provider, 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as ProviderIdParams;
    const body = req.body as UpdateProviderBody;
    const provider = await this.providerService.updateProvider(id, body);
    sendSuccess(res, provider);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as ProviderIdParams;
    const result = await this.providerService.deleteProvider(id);
    sendSuccess(res, result);
  };
}
