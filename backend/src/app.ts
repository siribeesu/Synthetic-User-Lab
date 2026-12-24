import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler } from './middleware/error.js';
import analyticsRoutes from './routes/analytics.js';
import authRoutes from './routes/auth.js';
import experimentRoutes from './routes/experiments.js';
import interviewRoutes from './routes/interviews.js';
import organizationRoutes from './routes/organizations.js';
import projectRoutes from './routes/projects.js';
import simulationRoutes from './routes/simulations.js';
import syntheticUserRoutes from './routes/syntheticUsers.js';
import validationAndReportRoutes from './routes/validationAndReports.js';

export const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  })
);
app.use(express.json({ limit: '5mb' }));
app.use(morgan('dev'));

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'synthetic-user-backend' });
});

app.use('/api/auth', authRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api', syntheticUserRoutes);
app.use('/api', interviewRoutes);
app.use('/api', experimentRoutes);
app.use('/api', simulationRoutes);
app.use('/api', analyticsRoutes);
app.use('/api', validationAndReportRoutes);

app.use(errorHandler);
