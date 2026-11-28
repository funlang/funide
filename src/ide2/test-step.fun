// IDE2 step smoke test. Run from the funide repository root:
//
//   ../fun/fun/funcmd-ide2 src/ide2/test-step.fun
//
// Exercises breakpoint -> step over -> step into -> step out -> continue.

use 'lib-os.fun';

var src = `
var x = 0;
fun add(n)
  var s = 0;
  s = s + n;
  result = s;
end fun;
x = add(2);
?. 'x=' & x;
`;

var bps = 'test-step.fun' & 9.toChar() & 5 & 10.toChar();
var w = 'Worker'.debug(src, 'test-step.fun', '', '', bps);
var hits = 0;
var st = '';
var ev = '';
var finished = false;
var reasons = '';

while not finished do
  ev = w.dbgPoll();
  if ev <> '' then
    ?. ev;
  end if;
  st = w.dbgState();
  if st = 'paused' then
    hits += 1;
    if hits = 1 then
      reasons &= 'bp ';
      w.dbgCmd('over');
    elsif hits = 2 then
      reasons &= 'over ';
      w.dbgCmd('into');
    elsif hits = 3 then
      reasons &= 'into ';
      w.dbgCmd('out');
    else
      reasons &= 'out ';
      w.dbgCmd('continue');
    end if;
  elsif st = 'done' or st = 'error' or st = 'stopped' then
    finished = true;
  end if;
  sleep(5);
end do;

ev = w.dbgPoll();
if ev <> '' then
  ?. ev;
end if;
?. 'state=' & st & ' hits=' & hits & ' path=' & reasons;
var e = w.error();
if e <> nil then
  ?. 'worker error: ' & e;
end if;
if hits < 4 then
  raise 'stepping did not produce four stops';
end if;
if st <> 'done' then
  raise 'worker did not finish: ' & st;
end if;
?. 'IDE2 step smoke: OK';
