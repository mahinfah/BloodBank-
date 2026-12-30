import { IsBoolean } from 'class-validator';

export class AttendanceDto {
  @IsBoolean()
  attended: boolean;
}
