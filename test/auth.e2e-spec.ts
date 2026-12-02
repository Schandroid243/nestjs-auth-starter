/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { App } from 'supertest/types';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import helmet from 'helmet';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module';
import { GlobalExceptionFilter } from './../src/common/filters/http-exception.filter';
import { truncateAllTables } from './helpers/db-cleanup';

describe('Auth & RBAC (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;

  const userPayload = {
    email: 'alice.e2e@example.com',
    password: 'StrongPassword123!',
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(helmet());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new GlobalExceptionFilter());

    await app.init();

    dataSource = app.get(DataSource);
    await dataSource.runMigrations();
    await truncateAllTables(dataSource);
  });

  afterEach(async () => {
    await truncateAllTables(dataSource);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('register -> login -> /auth/me succeeds for a new user', async () => {
    const server = app.getHttpServer();

    // Register a new user
    const registerResponse = await request(server)
      .post('/auth/register')
      .send(userPayload)
      .expect((res) => {
        if (![200, 201].includes(res.status)) {
          throw new Error(
            `Expected 200 or 201 on register, got ${res.status}: ${JSON.stringify(res.body)}`,
          );
        }
      });

    expect(registerResponse.body).toBeDefined();

    // Login with the new user
    const loginResponse = await request(server)
      .post('/auth/login')
      .send({
        email: userPayload.email,
        password: userPayload.password,
      })
      .expect((res) => {
        if (![200, 201].includes(res.status)) {
          throw new Error(
            `Expected 200 or 201 on login, got ${res.status}: ${JSON.stringify(res.body)}`,
          );
        }
      });

    const accessToken: string | undefined =
      loginResponse.body?.accessToken ?? loginResponse.body?.accessToken;
    const meReq = request(server).get('/auth/me');
    if (accessToken) {
      meReq.set(`Authorization`, `Bearer ${accessToken}`);
    } else if (loginResponse.headers['set-cookie']) {
      meReq.set('Cookie', loginResponse.headers['set-cookie']);
    }

    const meResponse = await meReq.expect(200);
    expect(meResponse.body.email).toBe(userPayload.email);
  });
});
