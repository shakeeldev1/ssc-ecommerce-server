import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { TransformResponseInterceptor } from './transform-response.interceptor';

const context = { getHandler: () => function handler() {} } as unknown as ExecutionContext;
const next = (value: unknown) => ({ handle: () => of(value) });

describe('TransformResponseInterceptor', () => {
  it('wraps ordinary responses in the success envelope', async () => {
    const reflector = { get: () => undefined } as unknown as Reflector;
    const interceptor = new TransformResponseInterceptor(reflector);
    const body = await firstValueFrom(interceptor.intercept(context, next({ id: 1 })));
    expect(body.success).toBe(true);
    expect(body.data).toEqual({ id: 1 });
  });

  it('leaves a raw route (a CSV file) untouched', async () => {
    const reflector = { get: () => true } as unknown as Reflector;
    const interceptor = new TransformResponseInterceptor(reflector);
    const csv = 'Invoice,Bill\r\nINV-1,500';
    const body = await firstValueFrom(interceptor.intercept(context, next(csv)));
    expect(body).toBe(csv);
  });

  it('still wraps when no reflector is given', async () => {
    const interceptor = new TransformResponseInterceptor();
    const body = await firstValueFrom(interceptor.intercept(context, next('x')));
    expect(body).toMatchObject({ success: true, data: 'x' });
  });
});
