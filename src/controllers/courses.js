import { supabase } from "../config/db.js"
import { groq } from "../config/ai.js";
import { getVideo } from "../services/video.service.js"
import "dotenv/config";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { v4 as uuidv4 } from "uuid";
import fs from 'fs'
import path from 'path'
import fontkit from "@pdf-lib/fontkit";

const PROMPT = `
You are an AI course content generator.

Rules (STRICT):
- Respond ONLY with valid JSON
- Do NOT add explanations or markdown
- Do NOT wrap response in code blocks
- "content" MUST be valid HTML
- Generate content for EACH topic provided
- Do NOT repeat the topic name inside the HTML content
- Do NOT include the topic name in headings
- The HTML must start directly with instructional content (e.g., <div> or <p>)
- Avoid duplicating the exact topic text anywhere inside "content"
- Avoid making tables


Schema:
{
  "chapterName": "string",
  "topics": [
    {
      "topic": "string",
      "content": "HTML string",
    }
  ]
}

User Input:
`;


export const generateImage = async (req , reply) => {
  try {
    const { prompt } = req.body || {};

    if (!prompt) {
      return reply.code(400).send({ error: "Prompt required" });
    }

    if (!process.env.IMAGE_API_KEY) {
      throw new Error("IMAGE_API_KEY missing");
    }

    const response = await fetch(
      "https://aigurulab.tech/api/generate-image",
      {
        method: "POST",
        headers: {
          "x-api-key": process.env.IMAGE_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          width: 1024,
          height: 1024,
          input: prompt,
          model: "sdxl",
          aspectRatio: "16:9",
        }),
      }
    );

    if (!response.ok) {
      const text = await response.text();
      req.log.error({
        status: response.status,
        body: text,
      });
      return reply.code(500).send({ error: "Image API failed", details: text });
    }

    const data = await response.json();

    if (!data?.image) {
      return reply.code(500).send({ error: "No image returned" });
    }

    // ✅ send image URL or base64 back to frontend
    return reply.send({
      image: data.image,
    });

  } catch (err) {
    req.log.error(err);
    reply.code(500).send({ error: err.message });
  }
};

export const getContent = async (req, reply) => {
  try {
    const { courseJson, courseTitle, courseId } = req.body;

    if (!courseJson?.chapters?.length) {
      return reply.code(400).send({ error: "Invalid course JSON" });
    }

    // ---- GENERATE CONTENT PER CHAPTER ----
    const courseContent = await Promise.all(
      courseJson.chapters.map(async (chapter) => {
        const completion = await groq.chat.completions.create({
          model: "openai/gpt-oss-120b",
          messages: [
            {
              role: "user",
              content: PROMPT + JSON.stringify(chapter),
            },
          ],
          temperature: 0.4,
        });

        const rawText = completion.choices[0]?.message?.content;
        if (!rawText) throw new Error("AI returned empty response");

        let parsed;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          console.error("RAW AI OUTPUT:", rawText);
          throw new Error("Invalid JSON returned by AI");
        }

        const youtubeVideos = await getVideo(chapter.chapterName);

        return {
          chapterName: parsed.chapterName,
          topics: parsed.topics,
          youtubeVideos,
        };
      })
    );

    // ---- UPDATE SUPABASE ----
    const { data, error } = await supabase
      .from("courses")
      .update({
        // ⚠️ make sure this column EXISTS
        course_content: courseContent,
        updated_at: new Date().toISOString(),
      })
      .eq("cid", courseId) // or .eq("id", courseId)
      .select()
      .single();

    if (error) {
      console.error("Supabase update failed:", error);
      return reply.code(500).send({ error: "Failed to update course content" });
    }

    // ---- RESPONSE ----
    return reply.send({
      courseName: courseTitle,
      chapters: courseContent,
    });
  } catch (err) {
    console.error(err);
    return reply.code(500).send({ error: "Failed to generate content" });
  }
};

export const getCourses = async (req, reply) => {
    try {
        const{data,error}= await supabase.from("courses").select("*")
        if(error){
            return reply.code(500).send({error:error.message})
        }
        return reply.code(200).send({
            courses:data
        })
    } catch (error) {
        return reply.code(500).send({error:error.message})
    }
}

export const enrollCourse = async (req, reply) => {
  try {
    const { uid, courseId } = req.body;

    if (!uid || !courseId) {
      return reply.code(400).send({
        error: "Phone number and course ID are required",
      });
    }

    // Check if already enrolled
    const { data: existing, error: fetchError } = await supabase
      .from("enrolled_courses")
      .select("*")
      .eq("worker_id", uid)
      .eq("cid", courseId)
      .maybeSingle(); // ✅ IMPORTANT

      // console.log(existing)

    if (fetchError) {
      return reply.code(500).send({ error: fetchError.message });
    }

    // Already enrolled
    if (existing) {
      return reply.code(200).send({
        message: "Already enrolled",
        enrolled: existing,
      });
    }

    // Insert enrollment
    const { data: inserted, error: insertError } = await supabase
      .from("enrolled_courses")
      .insert({
        worker_id: uid,
        cid: courseId,
      })
      .select()
      .single();

      console.log(inserted)

    if (insertError) {
      return reply.code(500).send({ error: insertError.message });
    }

    return reply.code(200).send({
      message: "Enrollment successful",
      enrolled: inserted,
    });
  } catch (error) {
    return reply.code(500).send({ error: error.message });
  }
};

export const getEnrolledCourses = async (req, reply) => {
  try {
    const {uid} = req.body;

    if (!uid) {
      return reply.code(400).send({
        error: "Phone number is required",
      });
    }

    const { data, error } = await supabase
      .from("enrolled_courses")
      .select(`
        *,
        courses (*)
      `)
      .eq("worker_id", uid);

      // console.log("Data",data)

    if (error) {
      return reply.code(500).send({ error: error.message });
    }

    return reply.code(200).send({
      enrolledCourses: data ?? [],
    });
  } catch (error) {
    return reply.code(500).send({ error: error.message });
  }
};

export const getCourseById = async (req, reply) => {
  try {
    const { id } = req.params;

    if (!id) {
      return reply.code(400).send({
        error: "Course ID is required",
      });
    }

    const { data, error } = await supabase
      .from("courses")
      .select(`
        *,
        enrolled_courses (
          id,
          phone,
          completed_chapters,
          created_at
        )
      `)
      .eq("id", id)
      .maybeSingle();

    if (error) {
      return reply.code(500).send({ error: error.message });
    }

    if (!data) {
      return reply.code(404).send({ error: "Course not found" });
    }

    // 🔹 Separate the data
    const { enrolled_courses, ...courseData } = data;

    return reply.code(200).send({
      course: [courseData],          // ✅ array
      enrolled_courses: enrolled_courses || [] // ✅ array
    });

  } catch (error) {
    return reply.code(500).send({ error: error.message });
  }
};

export const updateCompletedChapters = async (req, reply) => {
  try {
    const { uid, courseId, chapterIndex } = req.body;

    if (!uid || !courseId || chapterIndex === undefined) {
      return reply.code(400).send({
        error: "UID, courseId and chapterIndex are required",
      });
    }

    // 1️⃣ Fetch existing record
    const { data: existing, error: fetchError } = await supabase
      .from("enrolled_courses")
      .select("completed_chapters")
      .eq("worker_id", uid)
      .eq("cid", courseId)
      .single();

    if (fetchError) {
      return reply.code(500).send({ error: fetchError.message });
    }

    // 2️⃣ Handle null safely
    let updatedChapters = existing.completed_chapters || [];

    // 3️⃣ Avoid duplicates
    if (!updatedChapters.includes(chapterIndex)) {
      updatedChapters.push(chapterIndex);
    }

    // 4️⃣ Update database
    const { data: result, error } = await supabase
      .from("enrolled_courses")
      .update({
        completed_chapters: updatedChapters,
      })
      .eq("worker_id", uid)
      .eq("cid", courseId)
      .select()
      .single();

    if (error) {
      return reply.code(500).send({ error: error.message });
    }

    return reply.code(200).send(result);
  } catch (error) {
    return reply.code(500).send({ error: error.message });
  }
};

export const getCertificate = async (request, reply) => {
    try {
      const { courseId, uid } = request.body;
      console.log(request.body)

      if (!courseId) {
        return reply.status(400).send({
          error: "Course ID required",
        });
      }

      

      // 1️⃣ Get enrollment
      const { data: enrollment } = await supabase
        .from("enrolled_courses")
        .select("*")
        .eq("worker_id", uid)
        .eq("cid", courseId)
        .single();

      if (!enrollment) {
        return reply.status(400).send({
          error: "Not enrolled",
        });
      }

      console.log('getting course')

      // 2️⃣ Get course
      const { data: course } = await supabase
        .from("courses")
        .select("*")
        .eq("id", courseId)
        .single();

      if (!course) {
        return reply.status(404).send({
          error: "Course not found",
        });
      }

      console.log('checking completion')
      // 3️⃣ Verify completion
      const totalChapters = course.course_content?.length ?? 0;
      const completed = enrollment.completed_chapters ?? [];

      if (completed.length !== totalChapters) {
        return reply.status(400).send({
          error: "Course not fully completed",
        });
      }

      console.log('checking alreday exist certificate')
      // 4️⃣ Prevent duplicate
      const { data: existingCert } = await supabase
        .from("enrolled_courses")
        .select("certificate_url")
        .eq("worker_id", uid)
        .eq("cid", courseId)
        .maybeSingle();

      if (existingCert && existingCert.certificate_url) {
        return reply.send({
          certificateUrl: existingCert.certificate_url,
        });
      }

      console.log('downloading template')
      // 5️⃣ Download Canva template
      const { data: templateFile } = await supabase.storage
        .from("certificates")
        .download("hire_kar.png");

      if (!templateFile) {
        return reply.status(500).send({
          error: "Template not found",
        });
      }

      const templateBytes = await templateFile.arrayBuffer();

      console.log('creating pdf')
      // 6️⃣ Create PDF
      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([842, 595]);
      const { width, height } = page.getSize();
      pdfDoc.registerFontkit(fontkit);



      const pngImage = await pdfDoc.embedPng(templateBytes);

      page.drawImage(pngImage, {
        x: 0,
        y: 0,
        width: width,
        height: height,
      });

      const scriptFontBytes = fs.readFileSync(
  path.join(process.cwd(), "./src/fonts/shawn.ttf")
);

const regularFontBytes = fs.readFileSync(
  path.join(process.cwd(), "./src/fonts/eljita.ttf")
);

const scriptFont = await pdfDoc.embedFont(scriptFontBytes);
const regularFont = await pdfDoc.embedFont(regularFontBytes);


      console.log('getting student name')
      // Get student name
      const { data: profile } = await supabase
        .from("workers")
        .select("name")
        .eq("id", uid)
        .single();

      const formatName = (name) => {
  return name
    .toLowerCase()
    .split(" ")
    .filter(Boolean)
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join(" ");
};

const studentName = formatName(profile?.name || "Worker");


     const today = new Date();

const options = {
  year: "numeric",
  month: "long",
  day: "numeric",
};

const formattedDate = today.toLocaleDateString("en-US", options);


      // 🧑 Student Name
      const nameSize = 42;
      const nameWidth = scriptFont.widthOfTextAtSize(
        studentName,
        nameSize
      );

      page.drawText(studentName, {
        x: (width - nameWidth) / 2,
        y: height / 2 -20,
        size: nameSize,
        font: scriptFont,
        color: rgb(0.05, 0.25, 0.35),
      });

      console.log('writing sentence')

      console.log(course?.name)
      // 🏆 Completion Sentence
      const sentence = `for successfully completing the ${course?.name} on ${formattedDate}`;


      const sentenceSize = 18;
      const maxWidth = 600;
      const words = sentence.split(" ");
      let lines = [];
      let currentLine = "";

      for (let word of words) {
        const testLine = currentLine + word + " ";
        const width = regularFont.widthOfTextAtSize(
          testLine,
          sentenceSize
        );

        if (width > maxWidth) {
          lines.push(currentLine);
          currentLine = word + " ";
        } else {
          currentLine = testLine;
        }
      }
      lines.push(currentLine);

      lines.forEach((line, index) => {
        const textWidth = regularFont.widthOfTextAtSize(
          line.trim(),
          sentenceSize
        );


        page.drawText(line.trim(), {
          x: (842 - textWidth) / 2,
          y: height / 2 - 53-index*20,
          size: sentenceSize,
          font: regularFont,
          color: rgb(0.2, 0.2, 0.2),
        });
      });



      const pdfBytes = await pdfDoc.save();

      console.log('uploading to storage')
      // 7️⃣ Upload to storage
      const uniqueId = uuidv4();
const fileName = `${courseId}-${uniqueId}.pdf`;



     const { data: uploadData, error: uploadError } =
  await supabase.storage
    .from("certificates")
    .upload(fileName, pdfBytes, {
      contentType: "application/pdf",
      upsert: true,
      cacheControl: "0"
    });

if (uploadError) {
  console.error("Upload failed:", uploadError);
  return reply.status(500).send({
    error: "Upload failed",
  });
}


      console.log('getting public url')
      const { data: publicUrl } = supabase.storage
        .from("certificates")
        .getPublicUrl(fileName);

      console.log('saving to db')
      const date = Date.now();
      // 8️⃣ Save DB record
      await supabase.from("enrolled_courses").update({
        certificate_url: publicUrl.publicUrl,
        completed_at: new Date().toISOString(),
      }).eq("worker_id", uid).eq("cid", courseId);


      console.log('sending response')
      return reply.send({
        certificateUrl: publicUrl.publicUrl,
      });
    } catch (error) {
      console.error(error);
      return reply.status(500).send({
        error: "Internal Server Error",
      });
    }
}

export const getSkillPoints = async (req, reply) => {
  try {
    const { courseId } = req.body;
    const { data, error } = await supabase
      .from("courses")
    .select("*")
      .eq("id", courseId)
      .single();

      const point = data.course_json?.skill_points;
      // console.log(point)
    if (error) {
      return reply.code(500).send({ error: error.message });
    }
    return reply.code(200).send({
      skillPoints: point,
    });
  } catch (error) {
    return reply.code(500).send({ error: error.message });
  }
}

export const updateSkillPoints = async (req, reply) => {
  try {
    const { uid, courseId } = req.body;
    console.log(req.body)

const point = 350
    const { data, error } = await supabase
      .from("enrolled_courses")
      .select("*")
      .eq("cid", courseId)
      .eq("worker_id", uid)
      .single();

      console.log(data)

    if (error || !data) {
      return reply.code(404).send({ error: "Course has not been enrolled" });
    }

    if (data.points_awarded) {
      return reply.code(400).send({ error: "Points already awarded" });
    }


    const { data: worker, error: fetchError } = await supabase
  .from("workers")
  .select("skill_points")
  .eq("id", uid)
  .maybeSingle();

if (fetchError || !worker) {
  return reply.code(500).send({ error: "Worker not found" });
}

// 2️⃣ Handle null safely
const currentPoints = worker.skill_points ?? 0;
const newPoints = currentPoints + Number(point);

    const { error: updateError } = await supabase
  .from("workers")
  .update({ skill_points: newPoints })
  .eq("id", uid);

if (updateError) {
  return reply.code(500).send({ error: updateError.message });
}

    // ✅ Mark as awarded (FIXED COLUMN)
    await supabase
      .from("enrolled_courses")
      .update({ points_awarded: true })
      .eq("cid", courseId)
      .eq("worker_id", uid);

    return reply.code(200).send({
      message: "Skill points updated successfully",
    });

  } catch (error) {
    if (axios.isAxiosError(error)) {
  console.log("STATUS:", error.response?.status);
  console.log("DATA:", error.response?.data);
} else {
  console.log(error);
}

  }
};





