import java.io.IOException;
import java.util.concurrent.TimeUnit;

public final class JudgeLauncher {
    private static int waitFor(Process process, long seconds, int timeoutCode) throws InterruptedException {
        if (!process.waitFor(seconds, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            process.waitFor();
            return timeoutCode;
        }
        return process.exitValue();
    }

    public static void main(String[] args) throws IOException, InterruptedException {
        if (args.length != 1 || !args[0].matches("[A-Za-z_$][A-Za-z0-9_$]*")) System.exit(111);
        String className = args[0];
        Process compiler = new ProcessBuilder(
            "javac", "-J-Xms16m", "-J-Xmx256m", "-encoding", "UTF-8",
            "-d", "/work", "/source/" + className + ".java"
        ).inheritIO().start();
        int compileCode = waitFor(compiler, 10, 123);
        if (compileCode == 123) System.exit(123);
        if (compileCode != 0) System.exit(111);

        Process program = new ProcessBuilder(
            "java", "-Xms8m", "-Xmx256m", "-Dfile.encoding=UTF-8", "-cp", "/work", className
        ).inheritIO().start();
        System.exit(waitFor(program, 3, 124));
    }
}
