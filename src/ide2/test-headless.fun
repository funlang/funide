// Headless IDE2 smoke test. Run from the funide repository root:
//
//   ../fun/fun/funcmd-ide2 src/ide2/test-headless.fun
//
// It starts a debug worker, hits a breakpoint in a loop, evaluates a local,
// continues twice, and checks that the worker reaches "done".

use 'lib-os.fun';

var src = `
var x = 0;
fun add(n)
  var s = 0;
  for i = 1 to n do
    s = s + i;
  end do;
  result = s;
end fun;
x = add(3);
?. 'x=' & x;
`;

// Breakpoint on the loop body line (line 6 in the source above, including the
// leading newline).
var bps = 'test-headless.fun' & 9.toChar() & 6 & 10.toChar();
var w = 'Worker'.debug(src, 'test-headless.fun', '', '', bps);
var hits = 0;
var st = '';
var ev = '';
var finished = false;

while not finished do
  ev = w.dbgPoll();
  if ev <> '' then
    ?. ev;
  end if;
  st = w.dbgState();
  if st = 'paused' then
    hits += 1;
    if hits = 1 then
      w.dbgCmd('eval' & 9.toChar() & 'e1' & 9.toChar() & 's');
      w.dbgCmd('continue');
    elsif hits = 2 then
      w.dbgCmd('continue');
    else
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
?. 'state=' & st & ' hits=' & hits;
var e = w.error();
if e <> nil then
  ?. 'worker error: ' & e;
end if;
if hits < 1 then
  raise 'no breakpoint hit';
end if;
if st <> 'done' then
  raise 'worker did not finish: ' & st;
end if;
?. 'IDE2 headless smoke: OK';
