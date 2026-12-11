const MS_PER_DAY=86400000;

// Fecha del examen: la pone cada usuaria en Configuración (se guarda en este dispositivo).
// Sin fecha, la app no muestra cuenta atrás ni fases y el objetivo diario es fijo.
const EXAM_DATE_KEY="labquiz.exam-date.v1";
export const DAILY_GOAL_NO_DATE=50;

export function getExamDate(){
 try{
  const value=localStorage.getItem(EXAM_DATE_KEY);
  if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year,month,day]=value.split("-").map(Number);
  return new Date(year,month-1,day);
 }catch{return null}
}
export const getExamDateValue=()=>{try{const value=localStorage.getItem(EXAM_DATE_KEY);return value&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:""}catch{return ""}};
export function setExamDate(value){
 try{if(value)localStorage.setItem(EXAM_DATE_KEY,value);else localStorage.removeItem(EXAM_DATE_KEY)}catch{}
}
// días que faltan (0 = hoy, negativo = ya pasó); null si no hay fecha
export function daysUntilExam(today=new Date()){
 const exam=getExamDate();if(!exam) return null;
 const start=new Date(today);start.setHours(0,0,0,0);
 return Math.round((exam-start)/MS_PER_DAY);
}

export function getCountdown(now=new Date()){
 const exam=getExamDate();
 const diff=exam?exam.getTime()-now.getTime():0;
 const clamped=Math.max(0,diff);
 return {
  days:Math.floor(clamped/MS_PER_DAY),
  hours:Math.floor((clamped%MS_PER_DAY)/3600000),
  minutes:Math.floor((clamped%3600000)/60000),
  seconds:Math.floor((clamped%60000)/1000),
  isPast:diff<=0
 };
}
