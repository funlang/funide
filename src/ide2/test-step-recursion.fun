// IDE2 recursion stepping test. Run from the funide repository root:
//
//   ../fun/fun/funcmd-ide2 src/ide2/test-step-recursion.fun
//
// Breakpoint on the recursive call, then Step Over. The stop must stay in the
// frame where the user pressed the key (n = 2), not in the recursive callee
// (n = 1). Regression for the node-pointer step-over check.

use 'lib-os.fun';

var src = `
var total = 0;
fun sum(n)
  var s = 0;
  if n > 0 then
    s = sum(n - 1);
  end if;
  result = s + n;
end fun;
total = sum(2);
?. 'total=' & total;
`;

// Line 6 in the source above (the recursive call, including the leading
// newline). The worker expands the source name against the process cwd.
var path = 'test-step-recursion.fun';
var bps = path & 9.toChar() & 6 & 10.toChar();
var w = 'Worker'.debug(src, path, '', '', bps);

var st = '';
var ev = '';
var finished = false;
var pauses = 0;
var overSent = false;
var n1 = '';
var n2 = '';

while not finished do
  ev = w.dbgPoll();
  if ev <> '' then
    for line in ev.match(/[^\r\n]++/g) do
      var o = line.getJson();
      if o <> nil then
        ?. line;
        if o.type = 'eval' then
          if o.id = 'n1' then
            n1 = o.value;
          elsif o.id = 'n2' then
            n2 = o.value;
          end if;
        end if;
      end if;
    end do;
  end if;

  st = w.dbgState();
  if st = 'paused' then
    pauses += 1;
    if pauses = 1 then
      w.dbgCmd('eval' & 9.toChar() & 'n1' & 9.toChar() & 'n');
    else
      w.dbgCmd('eval' & 9.toChar() & 'n2' & 9.toChar() & 'n');
    end if;
    if pauses = 1 then
      // The breakpoint would otherwise fire again inside the callee; turn it
      // off so only the step-over check can produce the next stop.
      w.dbgCmd('bpoff' & 9.toChar() & path & 9.toChar() & 6);
      w.dbgCmd('over');
      overSent = true;
    elsif pauses >= 2 then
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
st = w.dbgState();
?. 'state=' & st & ' pauses=' & pauses;

var e = w.error();
if e <> nil then
  ?. 'worker error: ' & e;
end if;

if not overSent then raise 'no initial breakpoint hit'; end if;
if pauses < 2 then raise 'step over produced no stop'; end if;

var firstN = n1;
var secondN = n2;
?. 'n at first pause=' & firstN & ' n at step stop=' & secondN;
if firstN <> '2' then raise 'unexpected first-frame n: ' & firstN; end if;
if secondN <> '2' then
  raise 'step over stopped in the recursive callee (n=' & secondN & ')';
end if;
if st <> 'done' then raise 'worker did not finish: ' & st; end if;
?. 'IDE2 recursion stepping: OK';
