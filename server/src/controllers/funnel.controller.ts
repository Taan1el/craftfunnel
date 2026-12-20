import { Request, Response, NextFunction } from 'express';
import { FunnelService } from '../services/funnel.service.js';
import { FunnelStage } from '../../../shared/types.js';
import { expectObject, optionalMetadata, rejectUnknownKeys, requireString } from '../lib/validate.js';

export class FunnelController {
  constructor(private funnelService: FunnelService) {}

  getMetrics = (_req: Request, res: Response, next: NextFunction) => {
    try {
      const metrics = this.funnelService.getFunnelMetrics();
      res.json({ success: true, data: metrics });
    } catch (err) {
      next(err);
    }
  };

  track = (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = expectObject(req.body);
      rejectUnknownKeys(body, ['customer_id', 'stage', 'metadata']);
      const required = 'customer_id and stage are required';
      const customerId = requireString(body, 'customer_id', { max: 100, required });
      const stage = requireString(body, 'stage', { max: 50, required });
      const metadata = optionalMetadata(body);

      this.funnelService.track(customerId, stage as FunnelStage, metadata);
      res.status(201).json({ success: true });
    } catch (err) {
      next(err);
    }
  };
}
