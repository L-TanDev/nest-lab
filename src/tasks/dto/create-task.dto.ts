import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateTaskDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'title phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'title không được để trống' })
  @MaxLength(200, { message: 'title tối đa 200 ký tự' })
  title!: string;
}
