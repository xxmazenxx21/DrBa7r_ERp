import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { AnyUser } from './decorators/permissions.decorator';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @AnyUser()
  getHello() {
    return this.appService.getHello();
  }
}
