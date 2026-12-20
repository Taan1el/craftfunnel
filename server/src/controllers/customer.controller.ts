import { Request, Response, NextFunction } from 'express';
import { CustomerService } from '../services/customer.service.js';
import { sendProblem } from '../lib/problem.js';
import { idParam } from '../lib/validate.js';

export class CustomerController {
  constructor(private customerService: CustomerService) {}

  list = (_req: Request, res: Response, next: NextFunction) => {
    try {
      const customers = this.customerService.listCustomers();
      res.json({ success: true, data: customers });
    } catch (err) {
      next(err);
    }
  };

  getById = (req: Request, res: Response, next: NextFunction) => {
    try {
      const customer = this.customerService.getCustomer(idParam(req, 'id'));
      if (!customer) {
        sendProblem(req, res, 404, 'Customer not found');
        return;
      }
      res.json({ success: true, data: customer });
    } catch (err) {
      next(err);
    }
  };

  getTimeline = (req: Request, res: Response, next: NextFunction) => {
    try {
      const timeline = this.customerService.getTimeline(idParam(req, 'id'));
      if (!timeline) {
        sendProblem(req, res, 404, 'Customer not found');
        return;
      }
      res.json({ success: true, data: timeline });
    } catch (err) {
      next(err);
    }
  };
}
