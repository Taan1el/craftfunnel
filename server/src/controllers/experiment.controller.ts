import { Request, Response, NextFunction } from 'express';
import { ExperimentService } from '../services/experiment.service.js';
import { expectObject, rejectUnknownKeys, requireString } from '../lib/validate.js';

const REQUIRED = 'experiment_key and user_id are required';

function parseAssignment(body: unknown): { experimentKey: string; userId: string } {
  const fields = expectObject(body);
  rejectUnknownKeys(fields, ['experiment_key', 'user_id']);
  return {
    experimentKey: requireString(fields, 'experiment_key', { max: 100, required: REQUIRED }),
    userId: requireString(fields, 'user_id', { max: 200, required: REQUIRED }),
  };
}

export class ExperimentController {
  constructor(private expService: ExperimentService) {}

  list = (_req: Request, res: Response, next: NextFunction) => {
    try {
      const experiments = this.expService.listExperiments();
      res.json({ success: true, data: experiments });
    } catch (err) {
      next(err);
    }
  };

  evaluate = (req: Request, res: Response, next: NextFunction) => {
    try {
      const { experimentKey, userId } = parseAssignment(req.body);
      const result = this.expService.evaluate(experimentKey, userId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  convert = (req: Request, res: Response, next: NextFunction) => {
    try {
      const { experimentKey, userId } = parseAssignment(req.body);
      const converted = this.expService.trackConversion(experimentKey, userId);
      res.json({ success: true, data: { converted } });
    } catch (err) {
      next(err);
    }
  };
}
