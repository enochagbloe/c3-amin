import { z } from "zod";
export const currencies = ["GHS","USD","GBP","EUR"] as const;
const text = (min:number,max:number) => z.string().trim().min(min).max(max).refine(value => !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value),"Remove unsupported characters");
export const applicationSchema = z.object({
 submissionKey:z.string().uuid(),name:text(2,100),email:z.string().trim().email().max(254).transform(value=>value.toLowerCase()),department:text(2,120),
 neededBy:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{ const date=new Date(value+"T00:00:00Z");const today=new Date().toISOString().slice(0,10);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value&&value>=today&&date.getTime()<=Date.now()+366*86400000; },"Choose a valid expected date from today to one year ahead"),
 items:z.array(z.object({title:text(3,150),amount:z.string().regex(/^\d{1,9}(\.\d{1,2})?$/,"Enter an amount with at most two decimals").refine(value=>Number(value)>0,"Amount must be greater than zero"),reason:text(10,2000)}).strict()).min(1).max(20),
 website:z.string().max(0).default(""),confirmed:z.literal(true),
}).strict();
export const linkSchema=z.object({currency:z.enum(currencies).default("GHS")}).strict();
